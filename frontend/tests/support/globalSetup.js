import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const { criarAmbientePostgres, iniciarAPI, portaLivre } = require('../../../backend/tests/support/ambientePostgres');

export default async function globalSetup() {
    const banco = await criarAmbientePostgres();
    let api, vite;
    async function limpar() {
        await vite?.close();
        await api?.encerrar();
        await banco.encerrar();
        delete process.env.E2E_DATABASE_URL;
    }
    try {
        api = await iniciarAPI({ databaseUrl: banco.databaseUrl, origem: 'http://127.0.0.1:4189', porta: await portaLivre() });
        // A URL do banco fica apenas no processo de testes, nunca em variáveis VITE ou arquivos publicados.
        process.env.E2E_DATABASE_URL = banco.databaseUrl;
        vite = await createServer({
            root: fileURLToPath(new URL('../..', import.meta.url)),
            define: { 'import.meta.env.VITE_API_URL': JSON.stringify(`${api.url}/api`) },
            server: { host: '127.0.0.1', port: 4189, strictPort: true, hmr: false },
        });
        await vite.listen();
        return limpar;
    } catch (erro) { await limpar(); throw erro; }
}
