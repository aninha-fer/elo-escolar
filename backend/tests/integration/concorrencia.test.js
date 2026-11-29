const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');
const { setTimeout: esperar } = require('node:timers/promises');
const { criarAmbientePostgres, resetarBanco, iniciarAPI, portaLivre, credenciais } = require('../support/ambientePostgres');

let banco, api, dados, cookie;
const origem = 'http://127.0.0.1:4189';
async function solicitar(caminho, body, metodo = 'POST') {
    const res = await fetch(`${api.url}/api${caminho}`, { method: metodo,
        headers: { Origin: origem, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
before(async () => {
    banco = await criarAmbientePostgres();
    api = await iniciarAPI({ databaseUrl: banco.databaseUrl, origem, porta: await portaLivre() });
});
after(async () => { await api?.encerrar(); await banco?.encerrar(); });
beforeEach(async () => {
    dados = await resetarBanco(banco.prisma);
    cookie = undefined;
    const login = await solicitar('/auth/login', credenciais);
    assert.equal(login.status, 200);
    cookie = login.cookie;
});

async function criarAluno(nome, status) {
    return banco.prisma.aluno.create({ data: { pessoa: { create: { nome, status_geral: status === 'ATIVO' ? 'ATIVO' : 'INATIVO' } },
        turno: 'MANHA', dias_frequencia: [1, 2, 3, 4, 5], status } });
}

// Mantém a linha bloqueada até duas transações HTTP distintas aguardarem o mesmo recurso.
// Assim, a prova não depende da velocidade relativa das requisições ou de um sleep fixo.
async function disputarTurma(operacoes) {
    const trava = new Client({ connectionString: banco.databaseUrl });
    await trava.connect();
    let chamadas = [], simultaneas = false;
    try {
        await trava.query('BEGIN');
        await trava.query('SELECT id FROM turma WHERE id = $1 FOR UPDATE', [dados.turmaId]);
        chamadas = operacoes.map((acao) => acao());
        for (let i = 0; i < 200; i++) {
            const { rows } = await trava.query(`SELECT count(DISTINCT pid)::int AS total FROM pg_locks
                WHERE relation = 'turma'::regclass AND mode = 'RowShareLock'`);
            if (rows[0].total >= 3) { simultaneas = true; break; }
            await esperar(20);
        }
    } finally {
        await trava.query('ROLLBACK');
        await trava.end();
    }
    const resultados = await Promise.all(chamadas);
    assert.ok(simultaneas, 'Duas transações reais devem disputar o bloqueio da turma antes da liberação.');
    return resultados;
}

test('matrícula regular: duas requisições simultâneas disputam a última vaga sem exceder capacidade', async () => {
    await banco.prisma.matricula_turma.deleteMany();
    await banco.prisma.turma.update({ where: { id: dados.turmaId }, data: { capacidade_maxima: 1 } });
    const alunos = await Promise.all(['Concorrente A', 'Concorrente B'].map((nome) => criarAluno(nome, 'ATIVO')));
    const resultados = await disputarTurma(alunos.map((aluno) => () => solicitar('/matriculas/regular', { aluno_id: aluno.id, turma_id: dados.turmaId })));
    assert.deepEqual(resultados.map((r) => r.status).sort(), [201, 409]);
    const matriculas = await banco.prisma.matricula_turma.findMany({ where: { turma_id: dados.turmaId, status: 'ATIVO' } });
    assert.equal(matriculas.length, 1);
    assert.equal(matriculas[0].aluno_id, alunos[resultados.findIndex((r) => r.status === 201)].id);
    assert.equal(await banco.prisma.matricula_turma.count(), 1);
    assert.ok(resultados.find((r) => r.status === 409).body.conflitos.some((c) => c.codigo === 'CAPACIDADE_MAXIMA'));
});

test('ativação: rascunhos não reservam vaga e o perdedor mantém pessoa, aluno e planejamento sem alterações parciais', async () => {
    await banco.prisma.matricula_turma.deleteMany();
    await banco.prisma.turma.update({ where: { id: dados.turmaId }, data: { capacidade_maxima: 1 } });
    const alunos = await Promise.all(['Rascunho A', 'Rascunho B'].map((nome) => criarAluno(nome, 'RASCUNHO')));
    for (const aluno of alunos) await banco.prisma.matricula_turma.create({ data: {
        aluno_id: aluno.id, turma_id: dados.turmaId, status: 'PROVISORIO', data_inicio: new Date(`${dados.ano}-01-01T00:00:00Z`),
    } });
    const resultados = await disputarTurma(alunos.map((aluno) => () => solicitar(`/alunos/${aluno.id}`, { status: 'ATIVO' }, 'PATCH')));
    assert.deepEqual(resultados.map((r) => r.status).sort(), [200, 409]);
    for (let i = 0; i < alunos.length; i++) {
        const aluno = await banco.prisma.aluno.findUnique({ where: { id: alunos[i].id }, include: { pessoa: true, matriculas_turmas: true } });
        const vencedor = resultados[i].status === 200;
        assert.equal(aluno.status, vencedor ? 'ATIVO' : 'RASCUNHO');
        assert.equal(aluno.pessoa.status_geral, vencedor ? 'ATIVO' : 'INATIVO');
        assert.equal(aluno.matriculas_turmas[0].status, vencedor ? 'ATIVO' : 'PROVISORIO');
        assert.equal(aluno.matriculas_turmas[0].data_fim, null);
    }
    assert.equal(await banco.prisma.matricula_turma.count({ where: { status: 'ATIVO' } }), 1);
});

test('oficinas: disputa simultânea pela última vaga aceita uma inscrição e rejeita a outra integralmente', async () => {
    const oficina = await banco.prisma.turma.create({ data: { nome: 'Oficina concorrida', tipo: 'OFICINA', turno: 'MANHA',
        capacidade_maxima: 1, ambiente_id: dados.ambienteId,
        horarios: { create: { dia_semana: 1, hora_inicio: new Date('1970-01-01T08:15:00Z'), hora_fim: new Date('1970-01-01T10:00:00Z') } },
    } });
    dados.turmaId = oficina.id;
    const alunos = await Promise.all(['Inscrição A', 'Inscrição B'].map((nome) => criarAluno(nome, 'ATIVO')));
    const resultados = await disputarTurma(alunos.map((aluno) => () => solicitar('/matriculas/oficinas', { aluno_id: aluno.id, oficinas_ids: [oficina.id] })));
    assert.deepEqual(resultados.map((r) => r.status).sort(), [201, 409]);
    const matriculas = await banco.prisma.matricula_turma.findMany({ where: { turma_id: oficina.id } });
    assert.equal(matriculas.length, 1);
    assert.equal(matriculas[0].status, 'ATIVO');
    assert.equal(matriculas[0].aluno_id, alunos[resultados.findIndex((r) => r.status === 201)].id);
    assert.ok(resultados.find((r) => r.status === 409).body.conflitos.length);
});
