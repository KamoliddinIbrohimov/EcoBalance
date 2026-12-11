'use client';

import { PERMISSION } from '@eco/shared';
import {
  ArrowLeft,
  Bot,
  CheckCircle2,
  Coins,
  Cpu,
  Key,
  Loader2,
  Lock,
  MessageSquare,
  Plus,
  ShieldAlert,
  Trash2,
  Users2,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import { errorText } from '@/features/assistant/api';
import {
  useAiSettings,
  useUpdateAiSettings,
} from '@/features/platform-settings/use-ai-settings';
import { Alert, AlertDescription } from '@/shared/components/ui/alert';
import { Badge } from '@/shared/components/ui/badge';
import { Button } from '@/shared/components/ui/button';
import { Card } from '@/shared/components/ui/card';
import { ConfirmDialog } from '@/shared/components/ui/confirm-dialog';
import { Input } from '@/shared/components/ui/input';
import { Label } from '@/shared/components/ui/label';
import { UnderDevelopment } from '@/shared/components/layout/under-development';
import { formatDateTime } from '@/shared/lib/format-date';
import { useAuthStore } from '@/shared/stores/auth-store';

function nfmt(n: number): string {
  return new Intl.NumberFormat('uz-UZ').format(n);
}

export default function AiSettingsPage() {
  const canManage = useAuthStore((s) => s.hasPermission(PERMISSION.ROLES_MANAGE));
  const { data, isLoading } = useAiSettings();
  const update = useUpdateAiSettings();

  const [apiKey, setApiKey] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  if (!canManage) {
    return (
      <UnderDevelopment description="AI sozlamalarini boshqarish uchun Super Admin ruxsati kerak." />
    );
  }

  if (isLoading || !data) {
    return <Card className="p-8 text-center text-sm text-muted-foreground">Yuklanmoqda…</Card>;
  }

  const err = update.error;

  const onAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const key = apiKey.trim();
    if (!key) return;
    setNotice(null);
    update.mutate(
      { aiApiKey: key },
      {
        onSuccess: () => {
          setApiKey('');
          setNotice('API kalit qo‘shildi va ishga tushdi.');
        },
      },
    );
  };

  const userCount = data.usage.byRole.find((r) => r.role === 'USER')?.count ?? 0;
  const assistantCount = data.usage.byRole.find((r) => r.role === 'ASSISTANT')?.count ?? 0;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link
          href="/settings"
          className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Sozlamalar
        </Link>
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-primary/10 p-2.5 text-primary">
            <Bot className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">AI sozlamalari</h1>
            <p className="mt-0.5 text-sm text-muted-foreground">
              PedResearch Lab AI uchun API kalit va foydalanish statistikasi.
            </p>
          </div>
        </div>
      </div>

      {/* Statistika kartochkalari */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-start justify-between">
            <div>
              <div className="text-xs text-muted-foreground">Suhbatlar</div>
              <div className="mt-1 text-2xl font-bold text-foreground">
                {nfmt(data.usage.conversations)}
              </div>
            </div>
            <Users2 className="h-5 w-5 text-primary" />
          </div>
        </Card>
        <Card className="p-4">
          <div className="flex items-start justify-between">
            <div>
              <div className="text-xs text-muted-foreground">Barcha xabarlar</div>
              <div className="mt-1 text-2xl font-bold text-foreground">
                {nfmt(data.usage.messagesTotal)}
              </div>
              <div className="mt-1 text-[10px] text-muted-foreground">
                {nfmt(userCount)} savol · {nfmt(assistantCount)} javob
              </div>
            </div>
            <MessageSquare className="h-5 w-5 text-info" />
          </div>
        </Card>
        <Card className="p-4">
          <div className="flex items-start justify-between">
            <div>
              <div className="text-xs text-muted-foreground">Token sarfi</div>
              <div className="mt-1 text-2xl font-bold text-foreground">
                {nfmt(data.usage.tokensTotal)}
              </div>
              <div className="mt-1 text-[10px] text-muted-foreground">jami tokenlar</div>
            </div>
            <Coins className="h-5 w-5 text-warning" />
          </div>
        </Card>
        <Card className="p-4">
          <div className="flex items-start justify-between">
            <div>
              <div className="text-xs text-muted-foreground">Oxirgi xabar</div>
              <div className="mt-1 text-sm font-semibold text-foreground">
                {data.usage.lastMessageAt
                  ? formatDateTime(new Date(data.usage.lastMessageAt))
                  : '—'}
              </div>
            </div>
            <Cpu className="h-5 w-5 text-primary" />
          </div>
        </Card>
      </div>

      {/* API kalit */}
      <Card className="p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            <Key className="h-4 w-4" />
            Anthropic API kaliti
          </h2>
          {data.config.apiKeySet ? (
            <Badge variant="default" className="gap-1">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Saqlangan
            </Badge>
          ) : (
            <Badge variant="destructive" className="gap-1">
              <ShieldAlert className="h-3.5 w-3.5" />
              Kalit yo&apos;q
            </Badge>
          )}
        </div>

        {err ? (
          <Alert variant="destructive" className="mb-4">
            <AlertDescription>{errorText(err)}</AlertDescription>
          </Alert>
        ) : null}
        {notice ? (
          <Alert className="mb-4 border-primary/40 bg-primary/5">
            <AlertDescription className="text-primary">{notice}</AlertDescription>
          </Alert>
        ) : null}

        {data.config.apiKeySet ? (
          <div className="flex flex-col gap-3 rounded-xl border border-border bg-secondary/40 p-4 sm:flex-row sm:items-center">
            <Lock className="h-5 w-5 shrink-0 text-primary" />
            <div className="min-w-0 flex-1">
              <div className="truncate font-mono text-sm text-foreground" aria-label="Yashirin API kalit">
                {data.config.apiKey ?? '••••••••••••••••'}
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                {data.config.apiKeySource === 'env'
                  ? 'Server sozlamasida (.env) saqlangan — bu yerdan o‘chirib bo‘lmaydi.'
                  : 'Shifrlangan holda saqlangan. Kalitni ko‘rib bo‘lmaydi, faqat o‘chirish mumkin.'}
              </div>
            </div>
            {data.config.apiKeySource === 'db' ? (
              <Button
                type="button"
                variant="outline"
                className="shrink-0 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                disabled={update.isPending}
                onClick={() => setConfirmRemove(true)}
              >
                {update.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                O&apos;chirish
              </Button>
            ) : null}
          </div>
        ) : (
          <form onSubmit={onAdd} className="space-y-2" noValidate>
            <Label htmlFor="aiApiKey">Yangi kalit</Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="aiApiKey"
                type="password"
                placeholder="sk-ant-api03-..."
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                autoComplete="off"
                className="font-mono"
              />
              <Button type="submit" className="shrink-0" disabled={update.isPending || !apiKey.trim()}>
                {update.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                Qo&apos;shish
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Kalitni console.anthropic.com dan oling. Saqlashdan oldin kalit ishlashi tekshiriladi.
            </p>
          </form>
        )}
      </Card>

      <ConfirmDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title="API kalitni o‘chirasizmi?"
        description="Kalit o‘chirilgach, PedResearch Lab AI yangi kalit qo‘shilguncha ishlamaydi."
        confirmLabel="Ha, o‘chirish"
        loading={update.isPending}
        onConfirm={() => {
          setNotice(null);
          update.mutate(
            { removeApiKey: true },
            {
              onSuccess: () => {
                setConfirmRemove(false);
                setNotice('API kalit o‘chirildi.');
              },
            },
          );
        }}
      />
    </div>
  );
}
