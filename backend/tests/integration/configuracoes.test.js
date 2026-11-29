const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { criarAmbientePostgres, resetarBanco, iniciarAPI, portaLivre, credenciais } = require('../support/ambientePostgres');

const origem = 'http://127.0.0.1:4189';
let banco, api, dados, cookie;
async function solicitar(caminho, metodo = 'GET', body, sessao = cookie) {
    const res = await fetch(`${api.url}/api${caminho}`, { method: metodo,
        headers: { Origin: origem, 'Content-Type': 'application/json', ...(sessao ? { Cookie: sessao } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: res.status, body: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
before(async () => {
    banco = await criarAmbientePostgres();
    api = await iniciarAPI({ databaseUrl: banco.databaseUrl, origem, porta: await portaLivre() });
});
after(async () => { await api?.encerrar(); await banco?.encerrar(); });
beforeEach(async () => {
    dados = await resetarBanco(banco.prisma);
    const login = await solicitar('/auth/login', 'POST', credenciais, null);
    assert.equal(login.status, 200);
    cookie = login.cookie;
    const [sessao] = await banco.prisma.$queryRaw`SELECT count(*)::int AS total FROM session`;
    assert.equal(sessao.total, 1, 'A sessão HTTP deve ser gravada no schema isolado, junto aos dados do teste.');
});

test('horários: lista contrato, cria faixas sobrepostas e valida duração, duplicidade e imutabilidade', async () => {
    const lista = await solicitar('/horarios');
    assert.equal(lista.status, 200);
    assert.equal(lista.body.regulares.length, 2);
    assert.equal(lista.body.oficinas.length, 4);
    for (const [inicio, fim, turno] of [['08:15', '10:00', 'MANHA'], ['12:00', '13:00', 'MANHA'], ['12:01', '13:01', 'TARDE']]) {
        const criada = await solicitar('/horarios/oficinas', 'POST', { hora_inicio: inicio, hora_fim: fim });
        assert.equal(criada.status, 201);
        assert.equal(criada.body.turno, turno);
        assert.equal(criada.body.hora_fim, fim);
        assert.ok(await banco.prisma.horario_oficina.findUnique({ where: { id: criada.body.id } }));
    }
    assert.equal((await solicitar('/horarios/oficinas', 'POST', { hora_inicio: '08:15', hora_fim: '10:00' })).status, 409);
    for (const body of [{}, { hora_inicio: '25:00', hora_fim: '26:00' }, { hora_inicio: '10:00', hora_fim: '09:00' }]) {
        const invalida = await solicitar('/horarios/oficinas', 'POST', body);
        assert.equal(invalida.status, 400);
        assert.ok(Array.isArray(invalida.body.erros));
    }
    for (const metodo of ['PATCH', 'DELETE']) {
        const res = await fetch(`${api.url}/api/horarios/oficinas/1`, { method: metodo, headers: { Origin: origem, Cookie: cookie } });
        assert.equal(res.status, 404);
    }
    assert.equal(await banco.prisma.horario_oficina.count(), 7);
});

test('horários regulares: aplica amanhã em todas as turmas, preserva histórico e matrícula, rejeita versão obsoleta', async () => {
    const { body: lista } = await solicitar('/horarios');
    const manha = lista.regulares.find((h) => h.turno === 'MANHA');
    const originais = await banco.prisma.turma_horario.findMany({ where: { turma_id: dados.turmaId }, orderBy: { dia_semana: 'asc' } });
    const outraTurma = await banco.prisma.turma.create({ data: { nome: 'Outra turma do mesmo turno', tipo: 'REGULAR', turno: 'MANHA',
        ambiente_id: dados.ambienteId, ano_letivo_id: dados.calendarioId,
        horarios: { create: originais.map(({ dia_semana, hora_inicio, hora_fim }) => ({ dia_semana, hora_inicio, hora_fim })) },
    } });
    const matricula = await banco.prisma.matricula_turma.findFirst({ where: { aluno_id: dados.alunoId } });
    const dias = manha.vigente.dias.map((h) => ({ ...h, hora_inicio: h.dia_semana === 3 ? '13:00' : '08:00' }));
    const editada = await solicitar('/horarios/regulares/MANHA', 'PATCH', { versao: manha.versao, dias });
    assert.equal(editada.status, 200);
    const { hojeInstituicao, DIA_MS } = require('../../src/services/calendarioLetivo');
    const hoje = hojeInstituicao(), amanha = new Date(+hoje + DIA_MS);
    assert.equal(editada.body.data_inicio, amanha.toISOString().slice(0, 10));
    const historico = await banco.prisma.turma_horario.findMany({ where: { turma_id: dados.turmaId, data_fim: hoje }, orderBy: { dia_semana: 'asc' } });
    assert.equal(historico.length, 5);
    assert.deepEqual(historico.map((h) => [h.id, h.hora_inicio, h.hora_fim]), originais.map((h) => [h.id, h.hora_inicio, h.hora_fim]));
    const futuros = await banco.prisma.turma_horario.findMany({ where: { turma_id: dados.turmaId, data_inicio: amanha }, orderBy: { dia_semana: 'asc' } });
    assert.deepEqual(futuros.map((h) => h.hora_inicio.toISOString().slice(11, 16)), ['08:00', '08:00', '13:00', '08:00', '08:00']);
    assert.equal(await banco.prisma.turma_horario.count({ where: { turma_id: outraTurma.id, data_inicio: amanha } }), 5);
    assert.deepEqual(await banco.prisma.matricula_turma.findUnique({ where: { id: matricula.id } }), matricula);
    const atualizada = (await solicitar('/horarios')).body.regulares.find((h) => h.turno === 'MANHA');
    assert.deepEqual(atualizada.vigente, manha.vigente);
    assert.deepEqual(atualizada.proximo.dias, dias);
    assert.equal((await solicitar('/horarios/regulares/MANHA', 'PATCH', { versao: manha.versao, dias })).status, 409);
    assert.equal((await solicitar('/horarios/regulares/MANHA', 'PATCH', { versao: atualizada.versao, dias, data_inicio: '2099-01-01' })).status, 400);
    assert.equal((await solicitar('/horarios/regulares/INVALIDO', 'PATCH', { versao: atualizada.versao, dias })).status, 400);
});

test('calendários: lista e pagina, cadastra, edita, exige confirmação atual e mantém atomicidade', async () => {
    assert.equal((await solicitar('/anos-letivos')).body.length, 2);
    const pagina = await solicitar('/anos-letivos?paginado=true');
    assert.equal(pagina.status, 200);
    assert.equal(pagina.body.total, 2);
    assert.deepEqual(pagina.body.itens.map((a) => a.ano), [dados.ano + 1, dados.ano]);
    assert.equal((await solicitar('/anos-letivos?paginado=invalido')).status, 400);
    const ano = dados.ano + 2;
    const body = { ano, data_inicio: `${ano}-02-01`, data_fim: `${ano}-12-15` };
    const criado = await solicitar('/anos-letivos', 'POST', body);
    assert.equal(criado.status, 201);
    assert.equal((await solicitar('/anos-letivos', 'POST', body)).status, 409);
    const caminho = `/anos-letivos/${criado.body.id}`;
    assert.equal((await solicitar(caminho, 'PATCH', { data_inicio: `${ano}-02-02` })).status, 200);
    const mudanca = { data_fim: `${ano}-12-14` };
    const confirmar = await solicitar(caminho, 'PATCH', mudanca);
    assert.equal(confirmar.status, 409);
    assert.ok(confirmar.body.confirmacao);
    assert.equal((await banco.prisma.ano_letivo.findUnique({ where: { id: criado.body.id } })).data_fim.toISOString().slice(0, 10), body.data_fim);
    const confirmado = await solicitar(caminho, 'PATCH', { ...mudanca, confirmar_alteracao_fim: confirmar.body.confirmacao });
    assert.equal(confirmado.status, 200);
    assert.equal((await banco.prisma.ano_letivo.findUnique({ where: { id: criado.body.id } })).data_fim.toISOString().slice(0, 10), mudanca.data_fim);
});

test('calendários: 400 para entradas inválidas e 404 para calendário inexistente', async () => {
    for (const [caminho, metodo, body] of [
        ['/anos-letivos', 'POST', {}], ['/anos-letivos', 'POST', { ano: dados.ano + 3, data_inicio: '2026-02-30', data_fim: '2026-12-01' }],
        ['/anos-letivos/invalido', 'PATCH', { ano: 2030 }], ['/anos-letivos/1', 'PATCH', {}],
    ]) assert.equal((await solicitar(caminho, metodo, body)).status, 400);
    assert.equal((await solicitar('/anos-letivos/2147483647', 'PATCH', { ano: dados.ano + 3 })).status, 404);
});

test('rotas de configurações exigem sessão, perfil administrador e origem autorizada', async () => {
    const professor = await solicitar('/auth/login', 'POST', { ...credenciais, email: 'professor@example.invalid' }, null);
    assert.equal(professor.status, 200);
    for (const [caminho, metodo, body] of [
        ['/anos-letivos', 'GET'], ['/anos-letivos', 'POST', {}], ['/anos-letivos/1', 'PATCH', {}],
        ['/horarios', 'GET'], ['/horarios/oficinas', 'POST', {}], ['/horarios/regulares/MANHA', 'PATCH', {}],
    ]) {
        assert.equal((await solicitar(caminho, metodo, body, null)).status, 401);
        assert.equal((await solicitar(caminho, metodo, body, professor.cookie)).status, 403);
    }
    const res = await fetch(`${api.url}/api/anos-letivos`, { method: 'POST', headers: { Cookie: cookie, Origin: 'https://origem-invalida.example', 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(res.status, 403);
});
