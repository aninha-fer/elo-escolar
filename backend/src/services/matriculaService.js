const { sincronizarTurmasExpiradas } = require('./encerramentoTurmaService');
const { bloquearCalendarios, inicioMatriculaRegular, diaLetivo, fimLetivo } = require('./calendarioLetivo');
const prisma = require('../prismaClient');
const { horariosNaData } = require('./horarioVigencia');

const { fimMatricula, agoraInstituicao, filtroMatriculasAtivas } = require('./encerramentoAtividade');

const DIA_MS = 86400000;

function obterStatusVinculo(aluno) {
    if (!aluno || aluno.deleted_at || !['ATIVO', 'RASCUNHO'].includes(aluno.status)) {
        const erro = new Error('Aluno não encontrado ou inativo.');
        erro.statusCode = 404;
        throw erro;
    }
    return aluno.status === 'RASCUNHO' ? 'PROVISORIO' : 'ATIVO';
}

async function bloquearTurmas(tx, ids) {
    for (const id of [...new Set(ids)].sort((a, b) => a - b)) {
        await tx.$queryRaw`SELECT "id" FROM "turma" WHERE "id" = ${id} FOR UPDATE`;
    }
}

async function matricularTurmaRegularNaTransacao(tx, { aluno_id, turma_id }, { dataInicio, exigirAlunoAtivo = false } = {}) {
    await tx.$queryRaw`SELECT "id" FROM "aluno" WHERE "id" = ${aluno_id} FOR UPDATE`;
    const aluno = await tx.aluno.findUnique({ where: { id: aluno_id } });
    const status = obterStatusVinculo(aluno);
    if (exigirAlunoAtivo && aluno.status !== 'ATIVO') {
        throw Object.assign(new Error('Somente alunos ativos podem ser vinculados pela turma. Organize a turma do aluno em rascunho pelo cadastro ou pela edição do aluno.'), { statusCode: 409 });
    }
    await bloquearTurmas(tx, [turma_id]);
    const turma = await tx.turma.findUnique({ where: { id: turma_id }, include: { ano_letivo: true, horarios: true } });
    if (!turma || turma.deleted_at || turma.tipo !== 'REGULAR' || turma.status !== 'ATIVO') {
        const erro = new Error('A turma regular informada não existe ou está inativa.');
        erro.statusCode = 400;
        throw erro;
    }
    const inicioRegular = inicioMatriculaRegular(turma, dataInicio);
    const ativas = filtroMatriculasAtivas();
    const detalhes = [];
    if (turma.turno !== aluno.turno) detalhes.push({ codigo: 'TURNO_INCOMPATIVEL', mensagem: 'O turno da turma regular deve coincidir com o turno do aluno.' });
    if (aluno.dias_frequencia.some((dia) => !horariosNaData(turma.horarios, inicioRegular).some((horario) => horario.dia_semana === dia))) {
        detalhes.push({ codigo: 'FREQUENCIA_INSUFICIENTE', mensagem: 'A turma regular não oferece todos os dias de frequência do aluno.' });
    }
    const existente = await tx.matricula_turma.findFirst({
        where: { aluno_id, OR: [ativas, { status: 'PROVISORIO', data_fim: null }], turma: { tipo: 'REGULAR' } }
    });
    if (existente) detalhes.push({ codigo: 'MATRICULA_DUPLICADA', mensagem: 'O aluno já possui uma turma regular.' });
    if (status === 'ATIVO' && turma.capacidade_maxima != null) {
        const ocupacao = await tx.matricula_turma.count({ where: { turma_id, ...ativas } });
        if (ocupacao >= turma.capacidade_maxima) detalhes.push({ codigo: 'CAPACIDADE_MAXIMA', mensagem: 'Turma regular sem vagas disponíveis.' });
    }
    if (detalhes.length) {
        const erro = new Error('Conflitos de agenda identificados.');
        erro.isConflict = true;
        erro.detalhes = detalhes;
        throw erro;
    }
    return tx.matricula_turma.create({ data: { aluno_id, turma_id, status, data_inicio: status === 'ATIVO' ? inicioRegular : null } });
}

async function matricularTurmaRegularService(dados, { exigirAlunoAtivo = false } = {}) {
    await sincronizarTurmasExpiradas({ alunoIds: [dados.aluno_id] });
    return prisma.$transaction(async (tx) => { await bloquearCalendarios(tx); return matricularTurmaRegularNaTransacao(tx, dados, { exigirAlunoAtivo }); }, { isolationLevel: 'ReadCommitted' });
}

function obterDataInicioMatricula() {
    const partes = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(new Date());
    const valor = (tipo) => partes.find((parte) => parte.type === tipo).value;
    return new Date(`${valor('year')}-${valor('month')}-${valor('day')}T00:00:00.000Z`);
}

function obterInicio(data, hora) {
    return data.getTime() + hora.getUTCHours() * 3600000 +
        hora.getUTCMinutes() * 60000 + hora.getUTCSeconds() * 1000;
}

async function obterConflitosAtendimentos(tx, aluno_id, oficinas, dataInicio, statusVinculo) {
    const status = statusVinculo === 'PROVISORIO' ? { in: ['ATIVO', 'PROVISORIO'] } : 'ATIVO';
    const sessoes = await tx.atendimento_sessao.findMany({
        where: { status, data_cancelamento: null, atendimento_clinico: { aluno_id, status, data_cancelamento: null } },
        select: {
            id: true, atendimento_clinico_id: true, data_sessao: true,
            hora_inicio: true, duracao_minutos: true,
            atendimento_clinico: { select: { modalidade_cadastrada: { select: { nome: true } } } }
        }
    });
    const calendarios = await tx.ano_letivo.findMany();
    const conflitos = [];
    for (const sessao of sessoes) {
        const inicioSessao = obterInicio(sessao.data_sessao, sessao.hora_inicio);
        const fimSessao = inicioSessao + sessao.duracao_minutos * 60000;
        if (fimSessao <= dataInicio.getTime()) continue;

        for (const oficina of oficinas) {
            for (const horario of oficina.horarios) {
                // Inclui o dia anterior para oficinas noturnas, respeitando o início do vínculo.
                const primeiroDia = Math.max(sessao.data_sessao.getTime() - DIA_MS, dataInicio.getTime());
                const dia = new Date(primeiroDia);
                dia.setUTCDate(dia.getUTCDate() + (horario.dia_semana - (dia.getUTCDay() || 7) + 7) % 7);

                for (; dia.getTime() < fimSessao; dia.setUTCDate(dia.getUTCDate() + 7)) {
                    if (!diaLetivo(calendarios, dia)) continue;
                    const inicioOficina = obterInicio(dia, horario.hora_inicio);
                    let fimOficina = obterInicio(dia, horario.hora_fim);
                    if (fimOficina < inicioOficina) fimOficina += DIA_MS;
                    fimOficina = fimLetivo(calendarios, dia, fimOficina);
                    if (inicioOficina < fimSessao && fimOficina > inicioSessao) {
                        conflitos.push({
                            codigo: 'CHOQUE_HORARIO_ATENDIMENTO',
                            oficina_nome: oficina.nome,
                            detalhes: {
                                oficina_id: oficina.id,
                                data_oficina: dia.toISOString().slice(0, 10),
                                hora_inicio_oficina: new Date(inicioOficina).toISOString().slice(11, 16),
                                hora_fim_oficina: new Date(fimOficina).toISOString().slice(11, 16),
                                sessao_id: sessao.id,
                                atendimento_id: sessao.atendimento_clinico_id,
                                modalidade: sessao.atendimento_clinico.modalidade_cadastrada.nome,
                                data_sessao: sessao.data_sessao.toISOString().slice(0, 10),
                                hora_inicio: sessao.hora_inicio.toISOString().slice(11, 16),
                                data_fim: new Date(fimSessao).toISOString().slice(0, 10),
                                hora_fim: new Date(fimSessao).toISOString().slice(11, 16)
                            }
                        });
                    }
                }
            }
        }
    }
    return conflitos;
}

async function matricularOficinasService({ aluno_id, oficinas_ids }) {
    return prisma.$transaction(async (tx) => {
        await bloquearCalendarios(tx);
        // Compartilha o bloqueio usado na criação de atendimentos para o mesmo aluno.
        await tx.$queryRaw`SELECT "id" FROM "aluno" WHERE "id" = ${aluno_id} FOR UPDATE`;
        return matricularOficinasNaTransacao(tx, { aluno_id, oficinas_ids });
    }, { isolationLevel: 'ReadCommitted' });
}

async function matricularOficinasNaTransacao(tx, { aluno_id, oficinas_ids }) {
    const conflitos = [];

    const aluno = await tx.aluno.findUnique({
        where: { id: aluno_id }
    });

    const statusVinculo = obterStatusVinculo(aluno);
    await bloquearTurmas(tx, oficinas_ids);

    const dataInicio = obterDataInicioMatricula();
    const ativas = filtroMatriculasAtivas(dataInicio);
    const oficinas = await tx.turma.findMany({
        where: {
            id: { in: oficinas_ids },
            tipo: 'OFICINA',
            deleted_at: null,
            status: 'ATIVO'
        },
        include: { horarios: true }
    });

    if (oficinas.length !== oficinas_ids.length) {
        conflitos.push("Uma ou mais oficinas selecionadas são inválidas, não existem ou estão inativas.");
    }


    const vagasOcupadas = await tx.matricula_turma.groupBy({
        by: ['turma_id'],
        where: {
            turma_id: { in: oficinas_ids },
            ...ativas
        },
        _count: { turma_id: true }
    });

    const contagemVagas = vagasOcupadas.reduce((acc, curr) => {
        acc[curr.turma_id] = curr._count.turma_id;
        return acc;
    }, {});

    for (const oficina of oficinas) {
        if (oficina.turno !== aluno.turno) {
            conflitos.push({
                codigo: 'TURNO_INCOMPATIVEL',
                oficina_nome: oficina.nome,
                detalhes: {
                    turno_oficina: oficina.turno,
                    turno_aluno: aluno.turno,
                },
            });
        }

        const diasOficina = [...new Set(oficina.horarios.map(h => h.dia_semana))];
        const diasNaoAutorizados = diasOficina.filter(dia => !aluno.dias_frequencia.includes(dia));
        if (diasNaoAutorizados.length > 0) {
            conflitos.push({
                codigo: 'FREQUENCIA_INSUFICIENTE',
                oficina_nome: oficina.nome,
                detalhes: {
                    dias_exigidos: diasNaoAutorizados.join(', '),
                },
            });
        }

        const ocupacaoAtual = contagemVagas[oficina.id] || 0;
        if (statusVinculo === 'ATIVO' && oficina.capacidade_maxima != null && ocupacaoAtual >= oficina.capacidade_maxima) {
            conflitos.push({
                codigo: 'CAPACIDADE_MAXIMA',
                oficina_nome: oficina.nome,
                detalhes: {
                    capacidade: oficina.capacidade_maxima,
                },
            });
        }
    }

    // --- Início: Validação de Choque de Horários ---
    const matriculasAtuais = await tx.matricula_turma.findMany({
        where: {
            aluno_id: aluno.id,
            OR: [ativas, ...(statusVinculo === 'PROVISORIO' ? [{ status: 'PROVISORIO', data_fim: null }] : [])]
        },
        include: {
            turma: {
                include: { horarios: true }
            }
        }
    });

    const turmasMatriculadasIds = matriculasAtuais.map(m => m.turma_id);
    for (const oficina of oficinas) {
        if (turmasMatriculadasIds.includes(oficina.id)) {
            conflitos.push({
                codigo: 'MATRICULA_DUPLICADA',
                oficina_nome: oficina.nome,
            });
        }
    }

    const gradeAtual = [];
    for (const m of matriculasAtuais) {
        for (const h of m.turma.horarios) {
            gradeAtual.push({
                turma_nome: m.turma.nome,
                turma_tipo: m.turma.tipo,
                dia_semana: h.dia_semana,
                hora_inicio: h.hora_inicio.getTime(),
                hora_fim: h.hora_fim.getTime()
            });
        }
    }

    const gradeSolicitada = [];
    for (const oficina of oficinas) {
        if (turmasMatriculadasIds.includes(oficina.id)) {
            continue;
        }

        for (const h of oficina.horarios) {
            gradeSolicitada.push({
                turma_nome: oficina.nome,
                dia_semana: h.dia_semana,
                hora_inicio: h.hora_inicio.getTime(),
                hora_fim: h.hora_fim.getTime()
            });
        }
    }

    const temChoqueHorario = (h1, h2) => {
        return (h1.dia_semana === h2.dia_semana) &&
            (h1.hora_inicio < h2.hora_fim) &&
            (h1.hora_fim > h2.hora_inicio);
    };

    for (let i = 0; i < gradeSolicitada.length; i++) {
        for (let j = i + 1; j < gradeSolicitada.length; j++) {
            const req1 = gradeSolicitada[i];
            const req2 = gradeSolicitada[j];

            if (temChoqueHorario(req1, req2)) {
                conflitos.push({
                    codigo: 'OFICINAS_SIMULTANEAS',
                    detalhes: {
                        oficina_1: req1.turma_nome,
                        oficina_2: req2.turma_nome,
                        dia_semana: req1.dia_semana,
                    },
                });
            }
        }
    }

    for (const req of gradeSolicitada) {
        for (const atual of gradeAtual) {
            if (atual.turma_tipo === 'REGULAR') {
                continue;
            }

            if (temChoqueHorario(req, atual)) {
                conflitos.push({
                codigo: 'CHOQUE_HORARIO_OFICINA',
                oficina_nome: req.turma_nome,
                detalhes: {
                    oficina_matriculada: atual.turma_nome,
                    dia_semana: req.dia_semana,
                },
            });
            }
        }
    }

    // --- Fim: Validação de Choque de Horários ---

    conflitos.push(...await obterConflitosAtendimentos(tx, aluno.id, oficinas, dataInicio, statusVinculo));

    if (conflitos.length > 0) {
        const erroConflito = new Error('Conflitos de agenda identificados.');
        erroConflito.isConflict = true;
        erroConflito.detalhes = conflitos;
        throw erroConflito;
    }

    const novasMatriculas = [];
    for (const oficina of oficinas) {
        novasMatriculas.push(await tx.matricula_turma.create({
            data: {
                aluno_id: aluno.id,
                turma_id: oficina.id,
                data_inicio: statusVinculo === 'ATIVO' ? dataInicio : null,
                status: statusVinculo
            }
        }));
    }

    return {
        mensagem: "Agenda gerada com sucesso.",
        matriculas: novasMatriculas
    };
}

async function cancelarOficinaService({ aluno_id, matricula_id }) {
    return prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "aluno" WHERE "id" = ${aluno_id} FOR UPDATE`;
        const select = {
            id: true, aluno_id: true, turma_id: true, status: true, data_inicio: true, data_fim: true, turma: { select: { horarios: true } }
        };
        const matricula = await tx.matricula_turma.findFirst({
            where: { id: matricula_id, aluno_id, aluno: { deleted_at: null }, turma: { tipo: 'OFICINA' } },
            select
        });
        if (!matricula) {
            const erro = new Error('Inscrição em oficina não encontrada para este aluno.');
            erro.statusCode = 404;
            throw erro;
        }
        if (matricula.status === 'INATIVO' && matricula.data_fim) {
            return { mensagem: 'A inscrição já está cancelada.', matricula };
        }
        if (!['ATIVO', 'INATIVO'].includes(matricula.status)) {
            const erro = new Error('Use a remoção de vínculo provisório para retirar esta inscrição do planejamento.');
            erro.statusCode = 409;
            throw erro;
        }

        const dataFim = fimMatricula(matricula);
        const encerrada = await tx.matricula_turma.update({
            where: { id: matricula.id },
            data: { status: 'INATIVO', data_fim: dataFim },
            select
        });
        return { mensagem: 'Inscrição cancelada. As ocorrências já iniciadas foram preservadas.', matricula: encerrada };
    }, { isolationLevel: 'ReadCommitted' });
}

async function removerMatriculaProvisoriaService({ aluno_id, matricula_id }) {
    return prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "aluno" WHERE "id" = ${aluno_id} FOR UPDATE`;
        const matricula = await tx.matricula_turma.findFirst({
            where: { id: matricula_id, aluno_id, aluno: { deleted_at: null } }, include: { aluno: { select: { status: true } } }
        });
        if (!matricula) {
            const erro = new Error('Matrícula não encontrada para este aluno.');
            erro.statusCode = 404;
            throw erro;
        }
        if (matricula.status !== 'PROVISORIO' || matricula.aluno.status !== 'RASCUNHO') {
            const erro = new Error('Somente vínculos provisórios de um rascunho podem ser removidos do planejamento.');
            erro.statusCode = 409;
            throw erro;
        }
        if (matricula.data_fim) return { mensagem: 'Vínculo provisório já encerrado.' };
        await tx.matricula_turma.update({ where: { id: matricula_id }, data: { data_fim: new Date(agoraInstituicao().toISOString().slice(0, 10) + 'T00:00:00.000Z') } });
        return { mensagem: 'Vínculo provisório encerrado. O registro foi preservado.' };
    }, { isolationLevel: 'ReadCommitted' });
}

module.exports = { matricularOficinasService, cancelarOficinaService, obterStatusVinculo,
    matricularTurmaRegularNaTransacao, matricularTurmaRegularService, removerMatriculaProvisoriaService };
