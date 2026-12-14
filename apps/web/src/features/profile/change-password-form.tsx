'use client';

import { changePasswordSchema, type ChangePasswordInput } from '@eco/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2 } from 'lucide-react';
import { useForm } from 'react-hook-form';

import { FormField } from '@/features/auth/components/form-field';
import { useChangePassword } from '@/features/profile/use-profile';
import { Alert, AlertDescription } from '@/shared/components/ui/alert';
import { Button } from '@/shared/components/ui/button';
import { ApiError, refreshAuthSession } from '@/shared/lib/api-client';
import { useAuthStore } from '@/shared/stores/auth-store';

/**
 * Parolni almashtirish formasi — `/change-password` sahifasi va yuqoridagi
 * eslatma oynasi uchun umumiy. Muvaffaqiyatda store'da mustChangePassword=false.
 */
export function ChangePasswordForm({ onDone }: { onDone: () => void }) {
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const changePassword = useChangePassword();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ChangePasswordInput>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });

  // B1: hook store'ga yangi access tokenni yozadi; qo'shimcha /auth/refresh
  // chaqirmaymiz — bu "reuse detected" sabab bo'lgan.
  const onSubmit = handleSubmit((values) =>
    changePassword.mutate(values, {
      onSuccess: async (result) => {
        if (user) setUser({ ...user, mustChangePassword: false });
        // Yangi tokenlar qaytmasa (fallback) — to'liq qayta kirish.
        if (!result.accessToken) await refreshAuthSession();
        onDone();
      },
    }),
  );

  const rootError =
    changePassword.error instanceof ApiError
      ? changePassword.error.problem.title ?? 'Parolni almashtirib bo‘lmadi'
      : null;

  return (
    <>
      {rootError ? (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>{rootError}</AlertDescription>
        </Alert>
      ) : null}
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <FormField
          label="Joriy parol"
          type="password"
          autoComplete="current-password"
          error={errors.currentPassword?.message}
          {...register('currentPassword')}
        />
        <FormField
          label="Yangi parol"
          type="password"
          autoComplete="new-password"
          error={errors.newPassword?.message}
          {...register('newPassword')}
        />
        <FormField
          label="Yangi parolni takrorlang"
          type="password"
          autoComplete="new-password"
          error={errors.confirmPassword?.message}
          {...register('confirmPassword')}
        />
        <Button type="submit" size="lg" className="w-full" disabled={changePassword.isPending}>
          {changePassword.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Parolni almashtirish
        </Button>
      </form>
    </>
  );
}
