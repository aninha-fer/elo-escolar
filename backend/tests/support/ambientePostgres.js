const { Client } = require('pg');
const { PrismaClient } = require('@prisma/client');
const argon2 = require('argon2');
const { randomUUID, randomBytes } = require('node:crypto');
const { readdir, readFile } = require('node:fs/promises');
const { join, resolve } = require('node:path');
const { spawn } = require('node:child_process');
const { setTimeout: esperar } = require('node:timers/promises');
const { horariosTeste } = require('../../src/testHelpers/horarios');

const backend = resolve(__dirname, '../..');
const credenciais = { email: 'admin@example.invalid', senha: 'TesteAdmin123!' };
const validarSchema = (schema) => {
    if (!/^elo_teste_[a-f0-9]{32}$/.test(schema)) throw new Error('Schema de teste inválido.');
};

function clienteIsolado(databaseUrl) {
    const url = new URL(databaseUrl);
    validarSchema(url.searchParams.get('schema'));
    return new PrismaClient({ datasources: { db: { url: databaseUrl } } });
}

async function criarAmbientePostgres() {
    require('dotenv').config({ path: join(backend, '.env'), quiet: true });
    const base = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
    if (!base) throw new Error('Configure TEST_DATABASE_URL ou DATABASE_URL para executar as integrações.');
    const schema = `elo_teste_${randomUUID().replaceAll('-', '')}`;
    validarSchema(schema);
    const url = new URL(base);
    url.searchParams.set('schema', schema);
    url.searchParams.set('options', `-c search_path=${schema}`);
    const databaseUrl = url.toString();
    const admin = new Client({ connectionString: base, connectionTimeoutMillis: 10000 });
    await admin.connect();
    const prisma = clienteIsolado(databaseUrl);
    try {
        await admin.query(`CREATE SCHEMA "${schema}"`);
        await admin.query(`SET search_path TO "${schema}"`);
        const pasta = join(backend, 'prisma/migrations');
        const migrations = (await readdir(pasta, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort();
        for (const nome of migrations) {
            const sql = await readFile(join(pasta, nome, 'migration.sql'), 'utf8');
            // Todos os scripts atuais usam nomes locais. Um script com schema fixo exige revisão do isolamento.
            if (/\bpublic\s*\.|"public"\s*\.|\b(?:CREATE|DROP)\s+(?:DATABASE|SCHEMA)\b|\bsearch_path\b/i.test(sql)) {
                throw new Error(`Migration ${nome} contém operações fora do schema isolado.`);
            }
            await admin.query(sql);
        }
        const [contexto] = await prisma.$queryRaw`SELECT current_schema() AS schema`;
        if (contexto.schema !== schema) throw new Error('O Prisma não está conectado ao schema isolado.');
        return { schema, databaseUrl, prisma, async encerrar() {
            await prisma.$disconnect();
            validarSchema(schema);
            await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
            await admin.end();
        } };
    } catch (error) {
        await admin.query('ROLLBACK');
        await prisma.$disconnect();
        await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await admin.end();
        throw error;
    }
}

async function resetarBanco(prisma) {
    const [contexto] = await prisma.$queryRaw`SELECT current_schema() AS schema`;
    validarSchema(contexto.schema);
    const tabelas = await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = ${contexto.schema}`;
    const nomes = tabelas.map(({ tablename }) => `"${contexto.schema}"."${tablename.replaceAll('"', '""')}"`).join(', ');
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${nomes} RESTART IDENTITY CASCADE`);
    const senha_hash = await argon2.hash(credenciais.senha, { type: argon2.argon2id });
    const criarConta = (nome, email, role) => prisma.usuario.create({ data: {
        pessoa: { create: { nome } }, email, role, senha_hash, deve_trocar_senha: false,
    } });
    await criarConta('Administrador de testes', credenciais.email, 'admin');
    await criarConta('Professor de testes', 'professor@example.invalid', 'professor');
    const professor = await prisma.funcionario.create({ data: { cargo: 'Professor', pessoa: { create: { nome: 'Professor responsável' } } } });
    const clinico = await prisma.funcionario.create({ data: { cargo: 'Clínico', pessoa: { create: { nome: 'Clínico responsável' } } } });
    const ambiente = await prisma.ambiente.create({ data: { nome: 'Sala de testes' } });
    const ano = Number(new Intl.DateTimeFormat('en', { timeZone: 'America/Sao_Paulo', year: 'numeric' }).format(new Date()));
    const data = (valor) => new Date(`${valor}T00:00:00Z`);
    const calendario = await prisma.ano_letivo.create({ data: { ano, data_inicio: data(`${ano}-01-01`), data_fim: data(`${ano}-12-31`) } });
    await prisma.ano_letivo.create({ data: { ano: ano + 1, data_inicio: data(`${ano + 1}-01-01`), data_fim: data(`${ano + 1}-12-31`) } });
    const configuracao = horariosTeste();
    await prisma.horario_regular.createMany({ data: configuracao.horario_regular.map(({ id, ...h }) => h) });
    await prisma.horario_oficina.createMany({ data: configuracao.horario_oficina.map(({ id, ...h }) => h) });
    const modalidade = await prisma.modalidade.create({ data: { nome: 'Psicologia' } });
    const turma = await prisma.turma.create({ data: {
        nome: 'Turma regular de testes', tipo: 'REGULAR', turno: 'MANHA', capacidade_maxima: 10,
        ambiente_id: ambiente.id, ano_letivo_id: calendario.id,
        profissionais: { create: { profissional_id: professor.id } },
        horarios: { create: configuracao.horario_regular.filter((h) => h.turno === 'MANHA').map((h) => ({ dia_semana: h.dia_semana, hora_inicio: h.hora_inicio, hora_fim: h.hora_fim })) },
    } });
    const aluno = await prisma.aluno.create({ data: {
        pessoa: { create: { nome: 'Aluno de testes' } }, turno: 'MANHA', dias_frequencia: [1, 2, 3, 4, 5], status: 'ATIVO',
        matriculas_turmas: { create: { turma_id: turma.id, status: 'ATIVO', data_inicio: calendario.data_inicio } },
    } });
    return { ano, professorId: professor.id, clinicoId: clinico.id, ambienteId: ambiente.id,
        calendarioId: calendario.id, modalidadeId: modalidade.id, turmaId: turma.id, alunoId: aluno.id };
}

async function iniciarAPI({ databaseUrl, origem, porta = 0 }) {
    const env = { ...process.env, DATABASE_URL: databaseUrl, APP_ORIGIN: origem, PORT: String(porta),
        SESSION_SECRET: randomBytes(32).toString('hex'), NODE_ENV: 'test' };
    delete env.TRUST_PROXY_HOPS;
    const api = spawn(process.execPath, ['src/server.js'], { cwd: backend, windowsHide: true,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    let saida = '', erro = '';
    api.stdout.on('data', (d) => { saida += d.toString(); });
    api.stderr.on('data', (d) => { erro += d.toString(); });
    try {
        // O teste escolhe uma porta própria antes de iniciar o processo; não reutiliza API do usuário.
        for (let i = 0; i < 200; i++) {
            if (api.exitCode !== null) throw new Error(`A API de teste encerrou durante a inicialização. ${erro}`);
            if (saida.includes('Servidor rodando')) {
                const resposta = await fetch(`http://127.0.0.1:${porta}/healthz`).catch(() => null);
                if (resposta?.ok) return { url: `http://127.0.0.1:${porta}`, async encerrar() {
                    if (api.exitCode === null) { api.kill(); await new Promise((r) => api.once('exit', r)); }
                } };
            }
            await esperar(50);
        }
        throw new Error('Tempo esgotado ao iniciar a API de teste.');
    } catch (error) { api.kill(); throw error; }
}

async function portaLivre() {
    const servidor = require('node:net').createServer();
    await new Promise((r, rejeitar) => { servidor.once('error', rejeitar); servidor.listen(0, '127.0.0.1', r); });
    const { port } = servidor.address();
    await new Promise((r) => servidor.close(r));
    return port;
}

module.exports = { criarAmbientePostgres, clienteIsolado, resetarBanco, iniciarAPI, portaLivre, credenciais };
