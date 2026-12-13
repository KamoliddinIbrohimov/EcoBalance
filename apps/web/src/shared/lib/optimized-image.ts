/**
 * Mavzu matni, muqova va boshqa oddiy <img> rasmlarini Next.js rasm optimizatori
 * (`/_next/image`) orqali beradi: brauzerga JPG/PNG o'rniga WebP, ekranga mos
 * o'lchamda (o'lchovda taxminan 2 baravar kichik) va keshlangan holda boradi.
 * Bazadagi havolalar o'zgarmaydi — faqat ko'rsatish manzili almashadi.
 *
 * Optimallanadi: saytning o'z statik rasmlari (`/lesson-img/...`, `/landing/...`) va
 * public bucket (`.../ecobalance-public/...`) dagi JPG/PNG/WebP. GIF (animatsiya),
 * SVG, blob:/data: va begona saytlar — o'zgarishsiz.
 */
const RASTER = /\.(?:jpe?g|png|webp)$/i;
// next.config `images.deviceSizes` ichidagi qiymatlar bo'lishi shart.
const WIDTHS = [640, 828, 1080] as const;

function optimizable(src: string): boolean {
  if (!src || src.startsWith('/_next/')) return false;
  if (src.startsWith('/') && !src.startsWith('//')) return RASTER.test(src.split(/[?#]/)[0]!);
  try {
    const u = new URL(src);
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.pathname.includes('/ecobalance-public/') && RASTER.test(u.pathname);
  } catch {
    return false;
  }
}

export function optimizedImage(src: string, width: (typeof WIDTHS)[number] = 1080): string {
  return optimizable(src) ? `/_next/image?url=${encodeURIComponent(src)}&w=${width}&q=75` : src;
}

/** `srcSet` — telefon kichik, katta ekran kattaroq nusxani oladi. Optimallanmaydigan rasm uchun undefined. */
export function optimizedSrcSet(src: string): string | undefined {
  return optimizable(src) ? WIDTHS.map((w) => `${optimizedImage(src, w)} ${w}w`).join(', ') : undefined;
}
