export const config = {
  rewrites: [
    {
      source: '/api/:path*',
      destination: 'https://elo-escolar-homolog.onrender.com/api/:path*',
    },
    {
      source: '/(.*)',
      destination: '/index.html',
    },
  ],
};
