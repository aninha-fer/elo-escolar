const apiOrigin = process.env.RENDER_API_ORIGIN?.trim().replace(/\/+$/, '');

if (!apiOrigin?.startsWith('https://')) {
  throw new Error(
    'Configure RENDER_API_ORIGIN com a URL HTTPS da API deste ambiente.'
  );
}

export const config = {
  rewrites: [
    {
      source: '/api/:path*',
      destination: `https://elo-escolar-homolog.onrender.com/api/:path*`,
    },
    {
      source: '/(.*)',
      destination: '/index.html',
    },
  ],
};