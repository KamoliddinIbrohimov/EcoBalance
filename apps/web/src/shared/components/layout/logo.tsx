import Image from 'next/image';

import { cn } from '@/shared/lib/cn';

interface LogoProps {
  className?: string;
  showTagline?: boolean;
  /** Shior qatoriga qo'shimcha klass (masalan, tor ekranda yashirish). */
  taglineClassName?: string;
}

/**
 * Brand logo. Loads `/logo-leaf.png` from `apps/web/public/`.
 * Drop your logo file (PNG, SVG or WEBP) at that path — no code changes needed.
 * Logo shaffof fonli (faqat barg), shuning uchun yorug' va qorong'i fonda ham toza ko'rinadi.
 */
export function Logo({ className, showTagline = true, taglineClassName }: LogoProps) {
  return (
    <div className={cn('flex items-center gap-3', className)}>
      <Image
        src="/logo-leaf.png"
        alt="PedResearch Lab logo"
        width={48}
        height={48}
        className="h-12 w-12 shrink-0 object-contain drop-shadow-sm"
        priority
      />

      <div className="min-w-0">
        <div className="text-lg font-bold leading-tight tracking-tight text-primary">
          PedResearch Lab
        </div>
        {showTagline ? (
          <div className={cn('mt-0.5 text-[11px] leading-tight text-muted-foreground', taglineClassName)}>
            Ekologik monitoring va<br />uzluksiz ta&apos;lim platformasi
          </div>
        ) : null}
      </div>
    </div>
  );
}
