/* Bosh sahifa bezaklari: haqiqiy barg, shox va daraxt suratlari (Pexels, fon olib tashlangan),
   qush va tepaliklar — SVG */
import Image from 'next/image';

interface P {
  className?: string;
}

/** Bitta haqiqiy barg (sarlavhalar yonida). */
export function Leaf({ className }: P) {
  return <Image className={className} src="/landing/nature/leaf.webp" alt="" width={107} height={320} aria-hidden="true" />;
}

/** Qayrag'och shoxi (burchaklar uchun). */
export function LeafSpray({ className }: P) {
  return <Image className={className} src="/landing/nature/elm.webp" alt="" width={760} height={559} aria-hidden="true" />;
}

/** Haqiqiy daraxt. */
export function TreeLine({ className }: P) {
  return <Image className={className} src="/landing/nature/tree.webp" alt="" width={891} height={620} aria-hidden="true" />;
}

/** Uchayotgan qush. */
export function Bird({ className }: P) {
  return (
    <svg className={className} viewBox="0 0 60 30" aria-hidden="true">
      <path d="M2 14 C 12 4, 22 6, 30 16 C 38 6, 48 4, 58 12 C 48 10, 40 14, 30 22 C 20 14, 12 10, 2 14 Z" fill="currentColor" />
    </svg>
  );
}

/** Qatlamli tepaliklar. */
export function Hills({ className }: P) {
  return (
    <svg className={className} viewBox="0 0 1440 160" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 90 C 200 30, 380 40, 560 80 S 900 140, 1100 70 S 1340 40, 1440 70 L1440 160 L0 160 Z" fill="var(--hill-a)" />
      <path d="M0 120 C 240 70, 460 90, 700 120 S 1120 150, 1440 100 L1440 160 L0 160 Z" fill="var(--hill-b)" />
    </svg>
  );
}
