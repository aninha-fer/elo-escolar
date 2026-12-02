import { test, expect, salvar } from '../support/fixtures';

test('inscrição em oficinas considera intervalo completo, bloqueia sobreposição e aceita horários adjacentes', async ({ pagina, banco, dados }) => {
    const criarOficina = (nome, inicio, fim) => banco.turma.create({ data: {
        nome, tipo: 'OFICINA', turno: 'MANHA', capacidade_maxima: 5, ambiente_id: dados.ambienteId,
        profissionais: { create: { profissional_id: dados.professorId } },
        horarios: { create: { dia_semana: 1, hora_inicio: new Date(`1970-01-01T${inicio}:00Z`), hora_fim: new Date(`1970-01-01T${fim}:00Z`) } },
    } });
    const primeira = await criarOficina('Oficina longa', '08:15', '10:00');
    const sobreposta = await criarOficina('Oficina sobreposta', '09:45', '11:00');
    const adjacente = await criarOficina('Oficina adjacente', '10:00', '11:00');
    await pagina.goto(`/alunos/${dados.alunoId}`);
    await pagina.getByTestId('aluno-aba-oficinas').click();
    await pagina.getByTestId('aluno-oficinas-inscrever').click();
    await pagina.getByTestId(`oficina-${primeira.id}-selecionar`).click();
    await salvar(pagina, 'matriculas/oficinas', pagina.getByTestId('oficinas-selecao-confirmar'));
    await expect(pagina.getByTestId(`oficina-inscricao-${primeira.id}`)).toContainText('10:00');
    await pagina.getByTestId('aluno-oficinas-inscrever').click();
    await pagina.getByTestId(`oficina-${sobreposta.id}-selecionar`).click();
    await salvar(pagina, 'matriculas/oficinas', pagina.getByTestId('oficinas-selecao-confirmar'), 409);
    await expect(pagina.getByRole('alert')).toContainText('Conflitos detectados');
    await expect(pagina.getByRole('alert')).toContainText('Oficina longa');
    expect(await banco.matricula_turma.count({ where: { aluno_id: dados.alunoId, turma_id: sobreposta.id } })).toBe(0);
    await pagina.getByTestId('oficinas-selecao-confirmar').click();
    await pagina.getByTestId(`oficina-${sobreposta.id}-selecionar`).click();
    await pagina.getByTestId(`oficina-${adjacente.id}-selecionar`).click();
    await salvar(pagina, 'matriculas/oficinas', pagina.getByTestId('oficinas-selecao-confirmar'));
    await expect(pagina.getByTestId('oficinas-selecao')).toBeHidden();
    await expect(pagina.getByTestId(`oficina-inscricao-${adjacente.id}`)).toBeVisible();
    const matriculas = await banco.matricula_turma.findMany({ where: { aluno_id: dados.alunoId, turma: { tipo: 'OFICINA' } } });
    expect(matriculas.map((m) => m.turma_id).sort((a, b) => a - b)).toEqual([primeira.id, adjacente.id]);
});
