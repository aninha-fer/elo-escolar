const test = require('node:test');
const assert = require('node:assert/strict');
const prisma = require('../prismaClient');
const { criarHorarioOficinaService } = require('./horarioService');
const { editarHorarioRegularDTO, criarHorarioOficinaDTO } = require('../dtos/horarioDTO');
const { horariosTeste, clienteHorariosTeste } = require('../testHelpers/horarios');
const { fimMatricula } = require('./encerramentoAtividade');

test('encerramento ignora horários antigos e futuros ao decidir se a aula de hoje já começou', () => {
    const data = (valor) => new Date(`${valor}T00:00:00Z`);
    const hora = (valor) => new Date(`1970-01-01T${valor}:00Z`);
    const matricula = { data_inicio: data('2026-01-01'), data_fim: null, turma: { horarios: [
        { dia_semana: 1, hora_inicio: hora('07:00'), data_fim: data('2026-11-01') },
        { dia_semana: 1, hora_inicio: hora('10:00'), data_inicio: data('2026-11-02'), data_fim: data('2026-11-02') },
        { dia_semana: 1, hora_inicio: hora('08:00'), data_inicio: data('2026-11-03') },
    ] } };
    assert.deepEqual(fimMatricula(matricula, new Date('2026-11-02T09:00:00Z')), data('2026-11-01'));
    assert.deepEqual(fimMatricula(matricula, new Date('2026-11-02T10:00:00Z')), data('2026-11-02'));
});

test('cronograma exige cinco dias distintos, intervalos válidos e não permite escolher data de aplicação', () => {
    const dados = { dias: horariosTeste().horario_regular.slice(0, 5).map((h) => ({ dia_semana: h.dia_semana,
        hora_inicio: h.hora_inicio.toISOString().slice(11, 16), hora_fim: h.hora_fim.toISOString().slice(11, 16) })), versao: 'teste' };
    assert.equal(editarHorarioRegularDTO.safeParse(dados).success, true);
    for (const entrada of [{ ...dados, dias: dados.dias.slice(1) }, { ...dados, dias: Array(5).fill(dados.dias[0]) },
        { ...dados, dias: dados.dias.map((h) => ({ ...h, hora_fim: h.hora_inicio })) },
        { ...dados, data_inicio: '2027-03-01' }, { ...dados, dias: dados.dias.map((h) => ({ ...h, hora_inicio: '24:00' })) }]) {
        assert.equal(editarHorarioRegularDTO.safeParse(entrada).success, false);
    }
});

test('oficina aceita sobreposição e classifica pelo início, incluindo fronteira 12:00 e 12:01', async (t) => {
    const original = prisma.horario_oficina.create;
    t.after(() => { prisma.horario_oficina.create = original; });
    prisma.horario_oficina.create = async ({ data }) => ({ id: 1, ...data });
    for (const [inicio, turno] of [['11:30', 'MANHA'], ['12:00', 'MANHA'], ['12:01', 'TARDE']]) {
        assert.equal((await criarHorarioOficinaService({ hora_inicio: inicio, hora_fim: '13:00' })).turno, turno);
    }
    for (const dados of [{ hora_inicio: '10:00', hora_fim: '10:00' }, { hora_inicio: '10:00', hora_fim: '09:00' },
        { hora_inicio: '23:00', hora_fim: '01:00' }, { hora_inicio: '08:60', hora_fim: '10:00' }]) {
        assert.equal(criarHorarioOficinaDTO.safeParse(dados).success, false);
    }
    prisma.horario_oficina.create = async () => { throw Object.assign(new Error('duplicado'), { code: 'P2002' }); };
    await assert.rejects(criarHorarioOficinaService({ hora_inicio: '10:00', hora_fim: '11:00' }), { statusCode: 409 });
});

test('API de horários exige administração e não expõe edição nem exclusão de faixas de oficinas', async (t) => {
    const express = require('express'), app = express(); app.use(express.json());
    app.use((req, res, next) => { if (req.get('x-role')) req.usuario = { role: req.get('x-role') }; next(); });
    app.use('/api', require('../routes/horarioRoutes'));
    const original = prisma.$transaction;
    t.after(() => { prisma.$transaction = original; });
    prisma.$transaction = (callback) => callback({ ...clienteHorariosTeste(), $queryRaw: async () => [] });
    const server = app.listen(0, '127.0.0.1'); await new Promise((resolve) => server.once('listening', resolve));
    t.after(() => new Promise((resolve) => server.close(resolve)));
    const url = `http://127.0.0.1:${server.address().port}/api/horarios`;
    for (const [role, esperado] of [[null, 401], ['professor', 403], ['admin', 200]]) {
        const headers = role ? { 'x-role': role } : {};
        assert.equal((await fetch(url, { headers })).status, esperado);
        if (role !== 'admin') for (const [rota, method] of [['oficinas', 'POST'], ['regulares/MANHA', 'PATCH']]) {
            assert.equal((await fetch(`${url}/${rota}`, { method, headers })).status, esperado);
        }
    }
    for (const method of ['PATCH', 'DELETE']) assert.equal((await fetch(`${url}/oficinas/1`, { method, headers: { 'x-role': 'admin' } })).status, 404);
});

test('migration preserva horários existentes e protege faixas imutáveis no PostgreSQL', {
    skip: process.env.TESTAR_HORARIOS_POSTGRES !== '1',
}, async () => {
    require('dotenv').config({ quiet: true });
    const { Client } = require('pg'), { randomUUID } = require('node:crypto');
    const { readFileSync } = require('node:fs'), { join } = require('node:path');
    const client = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10000 });
    const schema = `teste_horarios_${randomUUID().replaceAll('-', '')}`;
    await client.connect();
    try {
        await client.query('BEGIN');
        await client.query(`CREATE SCHEMA "${schema}"; SET LOCAL search_path TO "${schema}";
            CREATE TYPE turno_padrao AS ENUM ('MANHA', 'TARDE');
            CREATE TABLE turma_horario (id SERIAL PRIMARY KEY, turma_id INT, dia_semana INT, hora_inicio TIME, hora_fim TIME);
            INSERT INTO turma_horario (turma_id, dia_semana, hora_inicio, hora_fim) VALUES (1, 1, '08:03', '11:57');`);
        const sql = readFileSync(join(__dirname, '../../prisma/migrations/20261128000000_parametrizacao_horarios/migration.sql'), 'utf8');
        await client.query(sql.replace(/^BEGIN;\s*/, '').replace(/COMMIT;\s*$/, ''));
        assert.deepEqual((await client.query('SELECT hora_inicio, hora_fim, data_inicio, data_fim FROM turma_horario')).rows,
            [{ hora_inicio: '08:03:00', hora_fim: '11:57:00', data_inicio: null, data_fim: null }]);
        assert.equal((await client.query('SELECT count(*)::int AS total FROM horario_regular')).rows[0].total, 10);
        assert.equal((await client.query('SELECT count(*)::int AS total FROM horario_oficina')).rows[0].total, 4);
        for (const consulta of ["UPDATE horario_oficina SET hora_fim = '11:59' WHERE id = 1", 'DELETE FROM horario_oficina WHERE id = 1']) {
            await client.query('SAVEPOINT imutabilidade');
            await assert.rejects(client.query(consulta), { code: '23001' });
            await client.query('ROLLBACK TO SAVEPOINT imutabilidade');
        }
        await client.query("INSERT INTO horario_oficina (turno, hora_inicio, hora_fim) VALUES ('MANHA', '08:15', '10:00')");
    } finally { await client.query('ROLLBACK'); await client.end(); }
});
