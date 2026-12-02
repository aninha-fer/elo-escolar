# React + Vite

## Deploy na Vercel

Use `frontend` como Root Directory do projeto. Configure as variáveis abaixo
em cada ambiente utilizado (Production, Preview ou ambiente personalizado):

| Variável | Valor |
| --- | --- |
| `RENDER_API_ORIGIN` | Origem HTTPS do backend daquele ambiente, sem `/api` e sem barra no final |
| `VITE_API_URL` | `/api` |

O `vercel.ts` usa `$RENDER_API_ORIGIN` com a lista `env` da rota. A Vercel
resolve a referência com as variáveis do deploy, sem depender de `process.env`
durante a compilação da configuração. A rota `/api` é encaminhada ao backend;
arquivos estáticos são servidos antes do fallback das páginas para `index.html`.

Depois de alterar uma variável na Vercel, faça um novo deploy. Uma variável
configurada somente em Production não fica disponível em Preview.

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.
