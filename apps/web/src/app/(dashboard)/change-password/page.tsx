'use client';

import { useRouter } from 'next/navigation';

import { ChangePasswordForm } from '@/features/profile/change-password-form';
import { Card } from '@/shared/components/ui/card';
import { getRoleHomePath } from '@/shared/lib/role-path';
import { useAuthStore } from '@/shared/stores/auth-store';

export default function ChangePasswordPage() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);

  return (
    <div className="mx-auto max-w-md">
      <Card className="p-6">
        <header className="mb-6">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Parolni almashtirish</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Parolingiz kamida 10 ta belgi, katta/kichik harf va raqam bo‘lishi kerak.
          </p>
        </header>
        <ChangePasswordForm onDone={() => router.replace(user ? getRoleHomePath(user.roles) : '/')} />
      </Card>
    </div>
  );
}
