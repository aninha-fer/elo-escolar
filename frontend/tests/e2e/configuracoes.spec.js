import { test, expect, salvar } from '../support/fixtures';

const titulos = ['Calendários cadastrados', 'Turmas regulares · Manhã', 'Turmas regulares · Tarde', 'Horários de oficinas', 'Modalidades cadastradas'];
const abrir = (pagina, titulo) => pagina.getByRole('button', { name: titulo, exact: true }).click();

test('todos os cards iniciam fechados, abrem por mouse/teclado e o cadastro usa somente o botão +', async ({ pagina }) => {
    await pagina.goto('/configuracoes');
    for (const titulo of titulos) {
        const botao = pagina.getByRole('button', { name: titulo, exact: true });
        await expect(botao).toHaveAttribute('aria-expanded', 'false');
        const conteudo = pagina.locator(`[id="${await botao.getAttribute('aria-controls')}"]`);
        await expect(conteudo).toBeHidden();
        await botao.click();
        await expect(botao).toHaveAttribute('aria-expanded', 'true');
        await expect(conteudo).toBeVisible();
        await expect(botao.locator('svg')).toHaveClass(/rotate-180/);
        await botao.press('Enter');
        await expect(conteudo).toBeHidden();
        await expect(botao.locator('svg')).not.toHaveClass(/rotate-180/);
    }
    for (const [cadastro, modal, titulo] of [
        ['calendario-cadastrar', 'calendario-cadastro', titulos[0]],
        ['horario-oficina-cadastrar', 'horario-oficina-formulario', titulos[3]],
        ['modalidade-cadastrar', 'modalidade-cadastro', titulos[4]],
    ]) {
        const botao = pagina.getByTestId(cadastro);
        await expect(botao).toHaveText('');
        await expect(botao.locator('svg')).toHaveCount(1);
        await botao.click();
        await expect(pagina.getByTestId(modal)).toBeVisible();
        await pagina.getByTestId(`${modal}-fechar`).click();
        await expect(pagina.getByRole('button', { name: titulo, exact: true })).toHaveAttribute('aria-expanded', 'false');
    }
});

test('oficina: valida intervalo, preserva dados após duplicidade e atualiza listagem sem permitir editar/remover', async ({ pagina, banco }) => {
    await pagina.goto('/configuracoes');
    await pagina.getByTestId('horario-oficina-cadastrar').click();
    const inicio = pagina.getByTestId('oficina-faixa-hora_inicio'), fim = pagina.getByTestId('oficina-faixa-hora_fim');
    const botao = pagina.getByTestId('horario-oficina-formulario-confirmar');
    await inicio.fill('10:00'); await fim.fill('09:00'); await botao.click();
    await expect(pagina.getByRole('alert')).toContainText(/término|posterior/i);
    expect(await banco.horario_oficina.count()).toBe(4);
    await inicio.fill('08:15'); await fim.fill('09:15');
    await salvar(pagina, 'horarios/oficinas', botao, 409);
    await expect(pagina.getByRole('alert')).toContainText(/cadastrad/i);
    await expect(inicio).toHaveValue('08:15'); await expect(fim).toHaveValue('09:15');
    await fim.fill('10:00');
    const criada = await salvar(pagina, 'horarios/oficinas', botao);
    await expect(pagina.getByTestId('horario-oficina-formulario')).toBeHidden();
    await abrir(pagina, 'Horários de oficinas');
    const regiao = pagina.getByRole('region', { name: 'Horários de oficinas' }).and(pagina.locator('div[role="region"]'));
    await expect(regiao).toContainText('08:15 – 10:00');
    await expect(regiao.getByRole('button')).toHaveCount(0);
    expect(await banco.horario_oficina.findUnique({ where: { id: criada.id } })).toBeTruthy();
});

test('regular: edição por dia rejeita versão obsoleta sem perder dados e aplica novo cronograma amanhã', async ({ pagina, banco, dados }) => {
    await pagina.goto('/configuracoes');
    await abrir(pagina, 'Turmas regulares · Manhã');
    await pagina.getByTestId('horario-regular-MANHA-editar').click();
    const segunda = pagina.getByTestId('regular-1-hora_inicio');
    await segunda.fill('08:00');
    await pagina.getByTestId('regular-3-hora_inicio').fill('13:00');
    const falha = async (rota) => rota.fulfill({ status: 409, json: { erro: 'Os horários foram alterados. Recarregue a configuração e revise os dados.' } });
    await pagina.route('**/api/horarios/regulares/MANHA', falha);
    await salvar(pagina, 'horarios/regulares/MANHA', pagina.getByTestId('horario-regular-formulario-confirmar'), 409);
    await expect(pagina.getByRole('alert')).toContainText('Os horários foram alterados');
    await expect(segunda).toHaveValue('08:00');
    await pagina.unroute('**/api/horarios/regulares/MANHA', falha);
    const salva = await salvar(pagina, 'horarios/regulares/MANHA', pagina.getByTestId('horario-regular-formulario-confirmar'), 200);
    await expect(pagina.getByTestId('horario-regular-formulario')).toBeHidden();
    await abrir(pagina, 'Turmas regulares · Manhã');
    const regiao = pagina.getByRole('region', { name: 'Turmas regulares · Manhã' }).and(pagina.locator('div[role="region"]'));
    await expect(regiao).toContainText('A partir de');
    await expect(regiao).toContainText('08:00');
    const novos = await banco.turma_horario.findMany({ where: { turma_id: dados.turmaId, data_inicio: new Date(`${salva.data_inicio}T00:00:00Z`) } });
    expect(novos).toHaveLength(5);
    expect(novos.find((h) => h.dia_semana === 3).hora_inicio.toISOString().slice(11, 16)).toBe('13:00');
    expect(await banco.matricula_turma.count({ where: { aluno_id: dados.alunoId, status: 'ATIVO' } })).toBe(1);
});

test('calendário: campos obrigatórios, duplicidade, persistência, recarga e confirmação de mudança do término', async ({ pagina, banco, dados }) => {
    await pagina.goto('/configuracoes');
    await pagina.getByTestId('calendario-cadastrar').click();
    const botao = pagina.getByTestId('calendario-novo-salvar');
    await botao.click();
    await expect(pagina.getByText('Informe a data inicial.')).toBeVisible();
    await pagina.getByTestId('calendario-novo-data_inicio').fill(`${dados.ano}-01-01`);
    await pagina.getByTestId('calendario-novo-data_fim').fill(`${dados.ano}-12-31`);
    await salvar(pagina, 'anos-letivos', botao, 409);
    await expect(pagina.getByTestId('calendario-novo-data_inicio')).toHaveValue(`${dados.ano}-01-01`);
    const ano = dados.ano + 2;
    for (const [campo, valor] of [['ano', String(ano)], ['data_inicio', `${ano}-02-01`], ['data_fim', `${ano}-12-15`]]) {
        await pagina.getByTestId(`calendario-novo-${campo}`).fill(valor);
    }
    const criado = await salvar(pagina, 'anos-letivos', botao);
    await expect(pagina.getByTestId('calendario-cadastro')).toBeHidden();
    await abrir(pagina, 'Calendários cadastrados');
    await expect(pagina.getByRole('region', { name: 'Calendários cadastrados' }).and(pagina.locator('div[role="region"]'))).toContainText(String(ano));
    await pagina.getByTestId(`calendario-${criado.id}-editar`).click();
    await pagina.getByTestId(`calendario-${criado.id}-data_fim`).fill(`${ano}-12-14`);
    await salvar(pagina, `anos-letivos/${criado.id}`, pagina.getByTestId(`calendario-${criado.id}-salvar`), 409);
    await expect(pagina.getByTestId('calendario-confirmar-termino')).toBeVisible();
    expect((await banco.ano_letivo.findUnique({ where: { id: criado.id } })).data_fim.toISOString().slice(0, 10)).toBe(`${ano}-12-15`);
    await salvar(pagina, `anos-letivos/${criado.id}`, pagina.getByTestId('calendario-confirmar-termino-confirmar'), 200);
    await expect(pagina.getByTestId('calendario-editar')).toBeHidden();
    expect((await banco.ano_letivo.findUnique({ where: { id: criado.id } })).data_fim.toISOString().slice(0, 10)).toBe(`${ano}-12-14`);
});

test('modalidade: rejeita duplicidade preservando texto e cadastra com atualização da lista', async ({ pagina, banco }) => {
    await pagina.goto('/configuracoes');
    await pagina.getByTestId('modalidade-cadastrar').click();
    const nome = pagina.getByTestId('modalidade-nome'), botao = pagina.getByTestId('modalidade-salvar');
    await nome.fill('Psicologia');
    await salvar(pagina, 'modalidades', botao, 409);
    await expect(nome).toHaveValue('Psicologia');
    await nome.fill('Fonoaudiologia de teste');
    const criada = await salvar(pagina, 'modalidades', botao);
    await expect(pagina.getByTestId('modalidade-cadastro')).toBeHidden();
    await abrir(pagina, 'Modalidades cadastradas');
    await expect(pagina.getByRole('region', { name: 'Modalidades cadastradas' }).and(pagina.locator('div[role="region"]'))).toContainText('Fonoaudiologia de teste');
    expect((await banco.modalidade.findUnique({ where: { id: criada.id } })).nome).toBe('Fonoaudiologia de teste');
});

test('falha na consulta de horários permite tentar novamente e recuperar os cards', async ({ pagina }) => {
    const falha = (rota) => rota.fulfill({ status: 500, json: { erro: 'Não foi possível processar os horários.' } });
    await pagina.route('**/api/horarios', falha);
    await pagina.goto('/configuracoes');
    await abrir(pagina, 'Horários das turmas');
    await expect(pagina.getByRole('alert')).toContainText('Não foi possível carregar os horários.');
    await pagina.unroute('**/api/horarios', falha);
    await pagina.getByRole('button', { name: 'Tentar novamente', exact: true }).click();
    await expect(pagina.getByRole('button', { name: 'Turmas regulares · Manhã', exact: true })).toHaveAttribute('aria-expanded', 'false');
    await abrir(pagina, 'Turmas regulares · Manhã');
    await expect(pagina.getByTestId('horario-regular-MANHA-editar')).toBeVisible();
});
