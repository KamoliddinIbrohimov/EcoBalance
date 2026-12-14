import path from 'node:path';
import { fileURLToPath } from 'node:url';

import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');
const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  output: 'standalone',
  devIndicators: false,
  // Monorepo: point tracing to workspace root so shared packages are bundled.
  outputFileTracingRoot: path.join(__dirname, '../..'),
  transpilePackages: ['@eco/shared'],
  // typedRoutes disabled until every route referenced by <Link> exists.
  // Re-enable in Phase 1 when the full route map is stable.
  typedRoutes: false,
  experimental: {
    optimizePackageImports: ['lucide-react'],
  },
  // Docker (Windows bind mount) fayl hodisalarini konteynerga yetkazmaydi —
  // faqat o'sha holatda polling yoqiladi (WATCH_POLL=1, docker-compose.yml).
  // Next'ning standart `ignored` (node_modules, .git, .next) saqlanadi, aks
  // holda polling node_modules'ni ham har soniyada aylanib CPU'ni yeydi.
  webpack: (config, { dev }) => {
    if (dev && process.env.WATCH_POLL === '1') {
      config.watchOptions = { ...config.watchOptions, poll: 1000, aggregateTimeout: 300 };
    }
    return config;
  },
  images: {
    // Optimallashtirilgan rasmlar 1 kun keshlanadi (standart 60 soniya).
    minimumCacheTTL: 86_400,
    // 2048/3840 olib tashlandi: 4K/yuqori DPR ekranlarda fon rasmlari 3840px
    // (~600 KB) bo'lib kelardi; 1920px ko'zga farqsiz, ~2 baravar yengil.
    deviceSizes: [640, 750, 828, 1080, 1200, 1920],
    remotePatterns: [
      { protocol: 'http', hostname: 'localhost' },
      { protocol: 'http', hostname: 'minio' },
      { protocol: 'https', hostname: '**.eco-balance.uz' },
      // Public bucket (yuklangan mavzu rasmlari, o'qituvchi suratlari)
      { protocol: 'https', hostname: 'pedresearch-lab.uz', pathname: '/ecobalance-public/**' },
    ],
  },
  async rewrites() {
    // Dev: nginx yo'q, API portiga to'g'ridan-to'g'ri proxy.
    // Prod: nginx handles /api/v1 → api:4000, so this never runs.
    const apiTarget = process.env.API_PROXY_TARGET ?? 'http://localhost:4000';
    return {
      beforeFiles: [],
      afterFiles: [
        {
          source: '/api/v1/:path*',
          destination: `${apiTarget}/api/v1/:path*`,
        },
      ],
      fallback: [],
    };
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(self)',
          },
        ],
      },
      {
        // Interaktiv mashqlar (Platforma 26 manbasidagi mustaqil HTML) — alohida, izolyatsiyalangan
        // muhitda ishlaydi: platforma cookie/API'siga kira olmaydi, tashqi tarmoqqa so'rov yubora olmaydi.
        source: '/interaktiv/:path*',
        headers: [
          {
            key: 'Content-Security-Policy',
            value:
              "sandbox allow-scripts allow-modals allow-popups; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'",
          },
        ],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
