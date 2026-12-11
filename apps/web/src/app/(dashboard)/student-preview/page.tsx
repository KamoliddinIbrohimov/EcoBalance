'use client';

import { PERMISSION } from '@eco/shared';
import { useQuery } from '@tanstack/react-query';
import { Eye, Loader2, LogOut } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';

import { groupsApi } from '@/features/groups/api/groups-api';
import { UnderDevelopment } from '@/shared/components/layout/under-development';
import { refreshAuthSession } from '@/shared/lib/api-client';
import { exposePreviewBridge, previewFrameName } from '@/shared/lib/preview';
import { useAuthStore } from '@/shared/stores/auth-store';

/**
 * O'qituvchi guruhini talaba qanday ko'rishini to'liq ekranda ko'radi. Sahifa iframe ichida ochiladi; server so'rovlarni shu guruh talabasi
 * nomidan (faqat ko'rish) bajaradi — hech narsa saqlanmaydi.
 */
export default function StudentPreviewPage() {
  const canManage = useAuthStore((s) => s.hasPermission(PERMISSION.GROUPS_MANAGE));
  const { data, isLoading } = useQuery({
    queryKey: ['groups', 'list'],
    queryFn: () => groupsApi.list(),
    enabled: canManage,
  });
  const groups = useMemo(() => (data?.data ?? []).filter((g) => g.isActive), [data]);
  const [groupId, setGroupId] = useState<string>('');
  const router = useRouter();

  useEffect(() => {
    if (!groupId && groups[0]) setGroupId(groups[0].id);
  }, [groups, groupId]);

  // Iframe tokenni shu oynadan oladi (refresh cookie faqat bitta joyda aylanadi).
  useEffect(() => {
    exposePreviewBridge({
      token: async () => useAuthStore.getState().accessToken ?? (await refreshAuthSession()).accessToken,
      refresh: async () => (await refreshAuthSession()).accessToken,
    });
    return () => exposePreviewBridge(undefined);
  }, []);

  if (!canManage) return <UnderDevelopment />;

  // To'liq ekran: tepada faqat «Chiqish» (va guruh bir nechta bo'lsa — tanlash), qolgani talaba oynasi.
  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-background">
      <div className="flex h-11 shrink-0 items-center gap-3 border-b border-border bg-primary/10 px-3">
        <span className="flex items-center gap-1.5 text-sm font-semibold text-primary">
          <Eye className="h-4 w-4" /> Talaba ko‘rinishi
        </span>
        {groups.length > 1 ? (
          <select
            value={groupId}
            onChange={(e) => setGroupId(e.target.value)}
            className="h-8 rounded-lg border border-input bg-background px-2 text-sm"
            aria-label="Guruh"
          >
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.nameUz} ({g.memberCount} talaba)
              </option>
            ))}
          </select>
        ) : null}
        <button
          type="button"
          onClick={() => router.push('/')}
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          <LogOut className="h-4 w-4" /> Chiqish
        </button>
      </div>
      {isLoading ? (
        <div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Yuklanmoqda…
        </div>
      ) : !groups.length ? (
        <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-muted-foreground">
          Faol guruh yo‘q. Avval «Guruhlar» bo‘limida guruh yarating va unga talaba qo‘shing.
        </div>
      ) : groupId ? (
        <iframe
          key={groupId}
          name={previewFrameName(groupId)}
          src="/"
          title="Talaba ko‘rinishi"
          className="min-h-0 w-full flex-1 border-0"
        />
      ) : null}
    </div>
  );
}
