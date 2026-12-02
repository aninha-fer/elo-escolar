export const config = {
  routes: [
    {
      src: '^/api(?:/(.*))?$',
      // A Vercel resolve esta referência usando as variáveis do deploy.
      dest: '$RENDER_API_ORIGIN/api/$1',
      env: ['RENDER_API_ORIGIN'],
    },
    { handle: 'filesystem' },
    {
      src: '^/.*$',
      dest: '/index.html',
    },
  ],
};
