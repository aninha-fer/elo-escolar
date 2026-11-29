import { test as base, expect } from '@playwright/test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { clienteIsolado, resetarBanco, credenciais } = require('../../../backend/tests/support/ambientePostgres');

export const test = base.extend({
    banco: async ({}, use) => {
        const prisma = clienteIsolado(process.env.E2E_DATABASE_URL);
        try { await use(prisma); } finally { await prisma.$disconnect(); }
    },
    dados: async ({ banco }, use) => { await use(await resetarBanco(banco)); },
    pagina: async ({ page, dados }, use) => {
        expect(dados.alunoId).toBeGreaterThan(0);
        const erros = [];
        page.on('pageerror', (erro) => erros.push(erro.message));
        await page.goto('/login');
        await page.getByTestId('login-email').fill(credenciais.email);
        await page.getByTestId('login-senha').fill(credenciais.senha);
        await page.getByTestId('login-entrar').click();
        await expect(page).toHaveURL(/\/$/);
        await use(page);
        expect(erros, 'A interação não deve causar exceções JavaScript no navegador.').toEqual([]);
    },
});
export { expect };

export async function salvar(pagina, endpoint, botao, status = 201) {
    const [res] = await Promise.all([
        pagina.waitForResponse((resposta) => new URL(resposta.url()).pathname === `/api/${endpoint}` && ['POST', 'PATCH'].includes(resposta.request().method())),
        botao.click(),
    ]);
    expect(res.status(), await res.text()).toBe(status);
    return res.json();
}
