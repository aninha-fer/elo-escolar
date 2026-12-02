const { createHash } = require('node:crypto');
const prisma = require('../prismaClient');
const { bloquearCalendarios, hojeInstituicao, DIA_MS } = require('./calendarioLetivo');
const { criarHorarioOficinaDTO, editarHorarioRegularDTO, turnoDTO } = require('../dtos/horarioDTO');

const hora = (valor) => valor.toISOString().slice(11, 16);
const converterHora = (valor) => new Date(`1970-01-01T${valor}:00.000Z`);
const erro = (mensagem, statusCode = 409) => Object.assign(new Error(mensagem), { statusCode });
const ordem = [{ data_inicio: 'asc' }, { dia_semana: 'asc' }];

function versoesRegulares(horarios, hoje) {
    const grupos = new Map();
    for (const h of horarios) {
        const chave = h.data_inicio.toISOString().slice(0, 10);
        if (!grupos.has(chave)) grupos.set(chave, { data_inicio: chave, dias: [] });
        grupos.get(chave).dias.push({ dia_semana: h.dia_semana, hora_inicio: hora(h.hora_inicio), hora_fim: hora(h.hora_fim) });
    }
    const versoes = [...grupos.values()].sort((a, b) => a.data_inicio.localeCompare(b.data_inicio));
    const data = hoje.toISOString().slice(0, 10);
    const vigente = versoes.filter((v) => v.data_inicio <= data).at(-1) ?? null;
    const proximo = versoes.find((v) => v.data_inicio > data) ?? null;
    const versao = createHash('sha256').update(JSON.stringify({ vigente, proximo })).digest('hex');
    return { vigente, proximo, versao };
}

async function listarHorariosService() {
    // A leitura conjunta não pode misturar versões durante a aplicação de uma alteração.
    return prisma.$transaction(async (tx) => {
        await bloquearCalendarios(tx);
        const hoje = hojeInstituicao();
        const regulares = await tx.horario_regular.findMany({ orderBy: ordem });
        const oficinas = await tx.horario_oficina.findMany({ orderBy: [{ hora_inicio: 'asc' }, { hora_fim: 'asc' }, { id: 'asc' }] });
        return {
            regulares: ['MANHA', 'TARDE'].map((turno) => ({ turno, ...versoesRegulares(regulares.filter((h) => h.turno === turno), hoje) })),
            oficinas: oficinas.map((h) => ({ id: h.id, turno: h.turno, hora_inicio: hora(h.hora_inicio), hora_fim: hora(h.hora_fim) })),
        };
    }, { isolationLevel: 'ReadCommitted' });
}

async function criarHorarioOficinaService(entrada) {
    const dados = criarHorarioOficinaDTO.parse(entrada);
    const turno = dados.hora_inicio <= '12:00' ? 'MANHA' : 'TARDE';
    try {
        const h = await prisma.horario_oficina.create({ data: {
            turno, hora_inicio: converterHora(dados.hora_inicio), hora_fim: converterHora(dados.hora_fim),
        } });
        return { id: h.id, turno, ...dados };
    } catch (error) {
        if (error.code === 'P2002') throw erro('Esta faixa de horário já está cadastrada.');
        throw error;
    }
}

async function resolverFaixaOficina(tx, dados) {
    const faixa = dados.horario_oficina_id !== undefined
        ? await tx.horario_oficina.findUnique({ where: { id: dados.horario_oficina_id } })
        : await tx.horario_oficina.findFirst({ where: { turno: dados.turno,
            hora_inicio: converterHora(dados.hora_inicio), hora_fim: converterHora(dados.hora_fim) } });
    if (!faixa) throw erro('Selecione uma faixa de horário cadastrada para a oficina.', 400);
    if (faixa.turno !== dados.turno) throw erro('O turno da oficina não corresponde à faixa selecionada.', 400);
    if ((dados.hora_inicio !== undefined && dados.hora_inicio !== hora(faixa.hora_inicio)) ||
        (dados.hora_fim !== undefined && dados.hora_fim !== hora(faixa.hora_fim))) {
        throw erro('Os horários informados não correspondem à faixa selecionada.', 400);
    }
    return { ...dados, hora_inicio: hora(faixa.hora_inicio), hora_fim: hora(faixa.hora_fim) };
}

async function gerarHorariosRegulares(tx, turno, versaoEsperada) {
    const todos = await tx.horario_regular.findMany({ where: { turno }, orderBy: ordem });
    const hoje = hojeInstituicao();
    const { vigente, proximo, versao } = versoesRegulares(todos, hoje);
    if (versaoEsperada !== undefined && versaoEsperada !== versao) throw erro('O cronograma foi alterado. Reabra o formulário e revise os horários.');
    if (!vigente || vigente.dias.length !== 5) throw erro('Cadastre o cronograma regular em Configurações.', 400);
    const datas = [vigente.data_inicio, ...(proximo ? [proximo.data_inicio] : [])];
    return todos.filter((h) => datas.includes(h.data_inicio.toISOString().slice(0, 10))).map((h) => ({
        dia_semana: h.dia_semana, hora_inicio: h.hora_inicio, hora_fim: h.hora_fim,
        data_inicio: h.data_inicio,
        data_fim: proximo && +h.data_inicio <= +hoje ? new Date(new Date(`${proximo.data_inicio}T00:00:00Z`).getTime() - DIA_MS) : null,
    }));
}

async function editarHorarioRegularService(turnoEntrada, entrada) {
    const turno = turnoDTO.parse(turnoEntrada);
    const dados = editarHorarioRegularDTO.parse(entrada);
    return prisma.$transaction(async (tx) => {
        // Mesmo bloqueio dos calendários, sempre antes de bloquear turmas ou alunos.
        await bloquearCalendarios(tx, true);
        const hoje = hojeInstituicao(), amanha = new Date(+hoje + DIA_MS);
        const atuais = await tx.horario_regular.findMany({ where: { turno }, orderBy: ordem });
        const configuracao = versoesRegulares(atuais, hoje);
        if (dados.versao !== configuracao.versao) throw erro('Os horários foram alterados. Recarregue a configuração e revise os dados.');
        const dias = [...dados.dias].sort((a, b) => a.dia_semana - b.dia_semana);
        if (JSON.stringify(dias) === JSON.stringify((configuracao.proximo ?? configuracao.vigente)?.dias)) {
            return { data_inicio: (configuracao.proximo ?? configuracao.vigente).data_inicio, alterado: false };
        }
        await tx.horario_regular.deleteMany({ where: { turno, data_inicio: { gte: amanha } } });
        await tx.horario_regular.createMany({ data: dias.map((dia) => ({ turno, dia_semana: dia.dia_semana,
            hora_inicio: converterHora(dia.hora_inicio), hora_fim: converterHora(dia.hora_fim), data_inicio: amanha })) });
        const turmas = await tx.turma.findMany({ where: { tipo: 'REGULAR', turno, deleted_at: null,
            ano_letivo: { data_fim: { gte: amanha } } }, select: { id: true }, orderBy: { id: 'asc' } });
        const turmaIds = turmas.map((t) => t.id);
        if (turmaIds.length) {
            await tx.turma_horario.deleteMany({ where: { turma_id: { in: turmaIds }, data_inicio: { gte: amanha } } });
            await tx.turma_horario.updateMany({ where: { turma_id: { in: turmaIds },
                OR: [{ data_fim: null }, { data_fim: { gte: amanha } }] }, data: { data_fim: hoje } });
            await tx.turma_horario.createMany({ data: turmaIds.flatMap((turma_id) => dias.map((dia) => ({
                turma_id, dia_semana: dia.dia_semana, hora_inicio: converterHora(dia.hora_inicio),
                hora_fim: converterHora(dia.hora_fim), data_inicio: amanha,
            }))) });
        }
        return { data_inicio: amanha.toISOString().slice(0, 10) };
    }, { isolationLevel: 'ReadCommitted', timeout: 15000 });
}

module.exports = { listarHorariosService, criarHorarioOficinaService, editarHorarioRegularService,
    resolverFaixaOficina, gerarHorariosRegulares, versoesRegulares };
