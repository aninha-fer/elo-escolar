const { spawnSync } = require('node:child_process');
const { readdirSync } = require('node:fs');
const { join, resolve } = require('node:path');

const raiz = resolve(__dirname, '..');
require('dotenv').config({ path: join(raiz, '.env'), quiet: true });
const arquivos = readdirSync(join(raiz, 'src/services')).filter((a) => a.endsWith('.test.js')).map((a) => `src/services/${a}`);
const resultado = spawnSync(process.execPath, ['--test', ...arquivos, 'tests/integration/*.test.js'], {
    cwd: raiz, stdio: 'inherit', windowsHide: true,
    env: { ...process.env,
        ...(process.env.TEST_DATABASE_URL ? { DATABASE_URL: process.env.TEST_DATABASE_URL } : {}),
        TESTAR_HORARIOS_POSTGRES: '1', TESTAR_VINCULOS_POSTGRES: '1', TESTAR_SESSAO_POSTGRES: '1', TESTAR_MATRICULAS_POSTGRES: '1' },
});
if (resultado.error) throw resultado.error;
process.exitCode = resultado.status ?? 1;
