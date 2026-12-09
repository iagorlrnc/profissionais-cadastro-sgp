import type { NextConfig } from 'next';

const dev = process.env.NODE_ENV !== 'production';

// Origens às quais o navegador pode se conectar: o próprio site, o projeto Supabase (API, Auth,
// Storage, Edge Functions e Realtime) e a API pública de localidades do IBGE.
function supabaseOrigins() {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL;
  try {
    const u = new URL(raw ?? '');
    return [u.origin, `${u.protocol === 'https:' ? 'wss' : 'ws'}://${u.host}`];
  } catch {
    return ['https://*.supabase.co', 'wss://*.supabase.co'];
  }
}

const csp = [
  "default-src 'self'",
  // O Next.js injeta scripts inline de inicialização; em desenvolvimento o HMR usa eval
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self' ${supabaseOrigins().join(' ')} https://servicodados.ibge.gov.br${dev ? ' ws: http://localhost:*' : ''}`,
  "worker-src 'self' blob:",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  ...(dev ? [] : ['upgrade-insecure-requests']),
].join('; ');

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Em desenvolvimento os portais são acessados por subdomínios de localhost
  // (sgp.localhost, consultor.localhost, to.localhost...)
  allowedDevOrigins: ['*.localhost'],
  turbopack: {
    root: __dirname,
  },
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          // HTTPS obrigatório em todos os subdomínios (sgp., consultor. e redes por UF)
          ...(dev ? [] : [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }]),
        ],
      },
    ];
  },
};

export default nextConfig;
