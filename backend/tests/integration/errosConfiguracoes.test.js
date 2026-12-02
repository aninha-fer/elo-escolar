const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const prisma = require('../../src/prismaClient');
const horarios = require('../../src/controllers/horarioController');
const calendarios = require('../../src/routes/anoLetivoRoutes');

after(() => prisma.$disconnect());

test('controllers de configurações: falhas inesperadas retornam 500 sem expor mensagem interna ou stack', async (t) => {
    const interno = new Error('credencial-interna-nao-deve-ser-exposta');
    for (const [objeto, metodo] of [[prisma, '$transaction'], [prisma.horario_oficina, 'create'], [prisma.ano_letivo, 'findMany']]) {
        const original = objeto[metodo];
        t.after(() => { objeto[metodo] = original; });
        objeto[metodo] = async () => { throw interno; };
    }
    const logs = t.mock.method(console, 'error', () => {});
    const app = express();
    app.use(express.json());
    app.get('/horarios', horarios.listar);
    app.post('/horarios/oficinas', horarios.criarOficina);
    app.patch('/horarios/regulares/:turno', horarios.editarRegular);
    app.use(calendarios);
    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    t.after(() => new Promise((r) => server.close(r)));
    const base = `http://127.0.0.1:${server.address().port}`;
    const dias = [1, 2, 3, 4, 5].map((dia_semana) => ({ dia_semana, hora_inicio: '08:00', hora_fim: '11:00' }));
    for (const [caminho, method, body] of [
        ['/horarios', 'GET'], ['/horarios/oficinas', 'POST', { hora_inicio: '08:00', hora_fim: '09:00' }],
        ['/horarios/regulares/MANHA', 'PATCH', { versao: 'a'.repeat(64), dias }],
        ['/anos-letivos', 'GET'], ['/anos-letivos', 'POST', { ano: 2090, data_inicio: '2090-01-01', data_fim: '2090-12-31' }],
        ['/anos-letivos/1', 'PATCH', { data_fim: '2090-12-20' }],
    ]) {
        const res = await fetch(`${base}${caminho}`, { method, headers: { 'Content-Type': 'application/json' },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
        assert.equal(res.status, 500, caminho);
        const resposta = await res.json();
        assert.deepEqual(Object.keys(resposta), ['erro']);
        assert.match(resposta.erro, /Não foi possível processar/);
        assert.doesNotMatch(JSON.stringify(resposta), /credencial|stack|Error/);
    }
    assert.equal(logs.mock.callCount(), 6);
});
