'use client';

import { KeyRound, X } from 'lucide-react';
import { useEffect, useState } from 'react';

import { ChangePasswordForm } from '@/features/profile/change-password-form';
import { Button } from '@/shared/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/components/ui/dialog';
import { useAuthStore } from '@/shared/stores/auth-store';

const HIDDEN_KEY = 'eco-pw-nudge-hidden';

/**
 * Ustoz bergan (vaqtinchalik) parol bilan kirganlarga yuqorida eslatma.
 * Almashtirish majburiy emas: «×» — shu seans davomida qayta chiqmaydi.
 */
export function PasswordNudge() {
  const must = useAuthStore((s) => !!s.user?.mustChangePassword);
  const [hidden, setHidden] = useState(true);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      setHidden(sessionStorage.getItem(HIDDEN_KEY) === '1');
    } catch {
      setHidden(false);
    }
  }, []);

  if (!must || hidden) return null;

  const hide = () => {
    setHidden(true);
    try {
      sessionStorage.setItem(HIDDEN_KEY, '1');
    } catch {
      /* sessionStorage yo'q — faqat shu sahifada yashiriladi */
    }
  };

  return (
    <>
      <div
        role="status"
        className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-foreground sm:mb-6"
      >
        <KeyRound className="h-4 w-4 shrink-0 text-warning" aria-hidden />
        <span className="min-w-0 flex-1">
          Parolni ustoz bergan — xavfsizlik uchun o‘zingiznikiga almashtiring.
        </span>
        <div className="flex items-center gap-1">
          <Button size="sm" onClick={() => setOpen(true)}>
            Almashtirish
          </Button>
          <Button size="icon" variant="ghost" className="h-8 w-8" onClick={hide} aria-label="Keyinroq">
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-[calc(100%-1.5rem)] max-w-md">
          <DialogHeader>
            <DialogTitle>Parolni almashtirish</DialogTitle>
            <DialogDescription>
              Yangi parol kamida 10 ta belgi, katta/kichik harf va raqamdan iborat bo‘lsin.
            </DialogDescription>
          </DialogHeader>
          {/* Muvaffaqiyatda mustChangePassword=false — eslatma o'zi yo'qoladi. */}
          <ChangePasswordForm onDone={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}
