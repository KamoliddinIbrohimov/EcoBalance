'use client';

import { PERMISSION, type AssignmentDto, type LessonDto, type QuizSummaryDto } from '@eco/shared';
import { useQuery } from '@tanstack/react-query';
import {
  BookOpen,
  ClipboardList,
  GraduationCap,
  ListChecks,
  Pencil,
  PlayCircle,
  Plus,
  Target,
  Wrench,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';

import { Markdown } from '@/features/assistant/markdown';
import { assignmentAudience, assignmentsApi } from '@/features/assignments/api/assignments-api';
import { AssignmentFormDialog } from '@/features/assignments/components/assignment-form-dialog';
import { AssignmentSubmitDialog } from '@/features/assignments/components/assignment-submit-dialog';
import { LessonFormDialog } from '@/features/learning/components/lesson-form-dialog';
import { groupsApi } from '@/features/groups/api/groups-api';
import { LessonVideos } from '@/features/learning/components/lesson-videos';
import { MaterialsPanel } from '@/features/learning/components/materials-panel';
import { LessonTestEditor } from '@/features/quizzes/components/lesson-test-editor';
import { Badge } from '@/shared/components/ui/badge';
import { Button } from '@/shared/components/ui/button';
import { Card } from '@/shared/components/ui/card';
import { apiClient } from '@/shared/lib/api-client';
import { cn } from '@/shared/lib/cn';
import { formatDateTime } from '@/shared/lib/format-date';
import { useAuthStore } from '@/shared/stores/auth-store';

/**
 * Har bir dars 4 bo'limdan iborat: Nazariya → Video → Topshiriqlar → Test.
 * Talaba bo'limlarni ko'radi va topshiradi; ustoz o'sha joyning o'zida to'ldiradi.
 */
export const SECTIONS = [
  { key: 'nazariya', label: 'Nazariya', hint: 'Nazariy material', icon: BookOpen },
  { key: 'video', label: 'Video', hint: 'Video dars', icon: PlayCircle },
  { key: 'topshiriqlar', label: 'Topshiriqlar', hint: 'Amaliy topshiriq', icon: ClipboardList },
  { key: 'test', label: 'Test', hint: 'Bilimni tekshirish', icon: GraduationCap },
] as const;
type SectionKey = (typeof SECTIONS)[number]['key'];

interface Props {
  lesson: LessonDto;
}

export function LessonSections({ lesson }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const raw = params?.get('bolim');
  const active: SectionKey = SECTIONS.some((s) => s.key === raw) ? (raw as SectionKey) : 'nazariya';
  const idx = SECTIONS.findIndex((s) => s.key === active);

  const go = (key: SectionKey) => {
    const q = new URLSearchParams(params?.toString());
    q.set('bolim', key);
    router.replace(`${pathname}?${q.toString()}`, { scroll: false });
  };

  const next = SECTIONS[idx + 1];

  return (
    <div className="space-y-5">
      <nav
        aria-label="Dars bo'limlari"
        className="grid grid-cols-2 gap-2 sm:grid-cols-4"
        role="tablist"
      >
        {SECTIONS.map((s, i) => {
          const Icon = s.icon;
          const on = s.key === active;
          return (
            <button
              key={s.key}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => go(s.key)}
              className={cn(
                'flex items-center gap-3 rounded-xl border p-3 text-left transition-colors',
                on
                  ? 'border-primary bg-primary/10 text-foreground'
                  : 'border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground',
              )}
            >
              <span
                className={cn(
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
                  on ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                )}
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-[11px] font-medium uppercase tracking-wider opacity-70">
                  {i + 1}-bo&apos;lim
                </span>
                <span className="block truncate text-sm font-semibold">{s.label}</span>
              </span>
            </button>
          );
        })}
      </nav>

      <div role="tabpanel">
        {active === 'nazariya' ? <TheorySection lesson={lesson} /> : null}
        {active === 'video' ? <VideoSection lesson={lesson} /> : null}
        {active === 'topshiriqlar' ? <TasksSection lesson={lesson} /> : null}
        {active === 'test' ? <TestSection lesson={lesson} /> : null}
      </div>

      {next ? (
        <div className="flex justify-end">
          <Button variant="outline" onClick={() => go(next.key)}>
            Keyingi bo&apos;lim: {next.label} →
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function SectionTitle({ icon: Icon, children, action }: { icon: typeof BookOpen; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-primary">
        <Icon className="h-4 w-4" />
        {children}
      </h2>
      {action}
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <Card className="p-6 text-center text-sm text-muted-foreground">{children}</Card>;
}

/* ---------------- 1. Nazariya ---------------- */
function TheorySection({ lesson }: Props) {
  const canEdit = useAuthStore((s) => s.hasPermission(PERMISSION.LESSONS_MANAGE));
  const [editing, setEditing] = useState(false);
  const empty = !lesson.objectiveUz && !lesson.equipmentUz && !lesson.theoryUz;

  return (
    <div className="space-y-4">
      {canEdit ? (
        <div className="flex justify-end">
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            <Pencil className="mr-1.5 h-4 w-4" />
            Nazariy matnni tahrirlash
          </Button>
        </div>
      ) : null}

      {lesson.objectiveUz ? (
        <Card className="p-5">
          <SectionTitle icon={Target}>Darsning maqsadi</SectionTitle>
          <p className="whitespace-pre-line text-sm leading-relaxed text-foreground">{lesson.objectiveUz}</p>
        </Card>
      ) : null}

      {lesson.equipmentUz ? (
        <Card className="p-5">
          <SectionTitle icon={Wrench}>Jihozlar</SectionTitle>
          <p className="whitespace-pre-line text-sm leading-relaxed text-foreground">{lesson.equipmentUz}</p>
        </Card>
      ) : null}

      {lesson.theoryUz ? (
        <Card className="p-6">
          <SectionTitle icon={BookOpen}>Nazariya</SectionTitle>
          <Markdown source={lesson.theoryUz} className="chat-md lesson-md text-foreground" />
        </Card>
      ) : null}

      {empty ? <Empty>Nazariy matn hali qo&apos;shilmagan.</Empty> : null}

      <MaterialsPanel
        lessonId={lesson.id}
        kind="files"
        title="Ma'ruza va qo'shimcha fayllar"
        emptyText="Fayllar hali yuklanmagan."
      />

      {canEdit ? (
        <LessonFormDialog
          open={editing}
          onOpenChange={setEditing}
            lesson={lesson}
        />
      ) : null}
    </div>
  );
}

/* ---------------- 2. Video ---------------- */
function VideoSection({ lesson }: Props) {
  const canManage = useAuthStore((s) => s.hasPermission(PERMISSION.MATERIALS_MANAGE));
  return (
    <div className="space-y-4">
      <LessonVideos
        lessonId={lesson.id}
        empty={canManage ? null : <Empty>Bu mavzu uchun video hali qo&apos;shilmagan.</Empty>}
      />
      {canManage ? (
        <MaterialsPanel
            lessonId={lesson.id}
          kind="videos"
          title="Video fayllar"
          emptyText="Video hali yuklanmagan. MP4 faylni shu yerga tashlang."
        />
      ) : null}
    </div>
  );
}

/* ---------------- 3. Topshiriqlar ---------------- */

/** Talaba: topshiriq holati (topshirildi / baholandi / qaytarildi) va mos tugma. */
function MyTaskAction({ assignment, onOpen }: { assignment: AssignmentDto; onOpen: () => void }) {
  const { data: mine, isLoading } = useQuery({
    queryKey: ['assignments', assignment.id, 'my-submission'],
    queryFn: () => assignmentsApi.mySubmission(assignment.id),
    staleTime: 30_000,
  });
  if (isLoading) return <Button size="sm" disabled>Javob yuborish</Button>;
  if (!mine) return <Button size="sm" onClick={onOpen}>Javob yuborish</Button>;
  const graded = mine.status === 'GRADED';
  const returned = mine.status === 'RETURNED';
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span
        className={cn(
          'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium',
          graded ? 'bg-primary/15 text-primary' : returned ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400' : 'bg-secondary text-foreground',
        )}
      >
        {graded ? `Baholandi: ${mine.score ?? 0}/${assignment.maxScore}` : returned ? 'Qaytarildi' : 'Topshirildi ✓'}
      </span>
      <Button size="sm" variant={returned ? 'default' : 'outline'} onClick={onOpen}>
        {graded ? 'Ko‘rish' : returned ? 'Qayta topshirish' : 'Javobni tahrirlash'}
      </Button>
    </div>
  );
}
interface Paginated<T> {
  data: T[];
}

function TasksSection({ lesson }: Props) {
  const canManage = useAuthStore((s) => s.hasPermission(PERMISSION.ASSIGNMENTS_MANAGE));
  const canSubmit = useAuthStore((s) => s.hasPermission(PERMISSION.ASSIGNMENTS_SUBMIT));
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<AssignmentDto | null>(null);
  const [submitting, setSubmitting] = useState<AssignmentDto | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const { data: groups } = useQuery({
    queryKey: ['groups', 'list'],
    queryFn: () => groupsApi.list(),
    enabled: canManage,
  });
  const audience = (a: AssignmentDto) => assignmentAudience(a.groupId, groups?.data);

  const { data: assignments, isLoading } = useQuery({
    queryKey: ['assignments', 'by-lesson', lesson.id],
    queryFn: async () => {
      const r = await apiClient.get<Paginated<AssignmentDto>>('/assignments', {
        params: { lessonId: lesson.id, perPage: 100 },
      });
      // dars topshiriqlari manbadagi tartibda (1, 2, 3…) ko'rinsin
      return [...r.data.data].sort((a, b) =>
        a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0,
      );
    },
  });

  return (
    <div className="space-y-4">
      {lesson.procedureUz.length > 0 ? (
        <Card className="p-6">
          <SectionTitle icon={ListChecks}>Amaliy ish tartibi</SectionTitle>
          <ol className="space-y-3">
            {lesson.procedureUz.map((task, i) => (
              <li key={i} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                  {i + 1}
                </span>
                <span className="text-sm leading-relaxed text-foreground">{task}</span>
              </li>
            ))}
          </ol>
        </Card>
      ) : null}

      <Card className="p-5">
        <SectionTitle
          icon={ClipboardList}
          action={
            canManage ? (
              <Button size="sm" onClick={() => setCreating(true)}>
                <Plus className="mr-1.5 h-4 w-4" />
                Topshiriq qo&apos;shish
              </Button>
            ) : null
          }
        >
          Topshiriqlar
        </SectionTitle>

        {isLoading ? (
          <p className="py-4 text-center text-sm text-muted-foreground">Yuklanmoqda…</p>
        ) : !assignments || assignments.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">
            {canManage
              ? "Bu darsga hali topshiriq qo'shilmagan. Topshiriq mavzuga biriktiriladi va barcha guruhlarga ko'rinadi — «Topshiriq qo'shish»ni bosing."
              : "Bu dars bo'yicha hozircha topshiriq yo'q."}
          </p>
        ) : (
          <ul className="space-y-2">
            {assignments.map((a) => (
              <li
                key={a.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 p-3"
              >
                {/* basis: tor ekranda tugmalar pastga o‘tadi, matn siqilib qolmaydi; ochilganda — to‘liq kenglik. */}
                <div className={`min-w-0 flex-1 ${openId === a.id ? 'basis-full' : 'basis-72'}`}>
                  <div className="font-medium text-foreground">{a.titleUz}</div>
                  {a.descriptionUz ? (
                    openId === a.id ? (
                      <Markdown source={a.descriptionUz} className="chat-md lesson-md task-md mt-2 text-foreground" />
                    ) : (
                      <p className="mt-1 line-clamp-2 whitespace-pre-line text-sm text-muted-foreground">
                        {a.descriptionUz
                          .replace(/!\[[^\]\n]*\]\([^)\s]*\)/g, '')
                          .replace(/\[([^\]\n]*)\]\([^)\s]*\)/g, '$1')
                          .replace(/[#|*]+/g, ' ')
                          .replace(/-{3,}/g, ' ')}
                      </p>
                    )
                  ) : null}
                  {a.descriptionUz ? (
                    <button
                      type="button"
                      onClick={() => setOpenId(openId === a.id ? null : a.id)}
                      className="mt-1 text-xs font-medium text-primary hover:underline"
                    >
                      {openId === a.id ? 'Yig‘ish' : 'To‘liq ko‘rish'}
                    </button>
                  ) : null}
                  <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                    {a.dueAt ? (
                      <Badge variant="outline">Muddat: {formatDateTime(new Date(a.dueAt))}</Badge>
                    ) : null}
                    <Badge variant="secondary">Maks: {a.maxScore} ball</Badge>
                    {canManage && audience(a) ? <Badge variant="outline">Guruh: {audience(a)}</Badge> : null}
                    {canManage ? <Badge variant="outline">Javoblar: {a.submissionCount}</Badge> : null}
                  </div>
                </div>
                <div className="flex gap-2">
                  {canSubmit && a.kind === 'TASK' ? <MyTaskAction assignment={a} onOpen={() => setSubmitting(a)} /> : null}
                  {canSubmit && a.kind !== 'TASK' ? (
                    <Button size="sm" variant="outline" asChild>
                      <Link href="/assignments">Ochish</Link>
                    </Button>
                  ) : null}
                  {canManage ? (
                    <>
                      <Button size="sm" variant="outline" onClick={() => setEditing(a)}>
                        Tahrirlash
                      </Button>
                      <Button size="sm" variant="outline" asChild>
                        <Link href="/assignments">Tekshirish</Link>
                      </Button>
                    </>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {canManage ? (
        <AssignmentFormDialog
          open={creating || !!editing}
          onOpenChange={(o) => {
            if (!o) {
              setCreating(false);
              setEditing(null);
            }
          }}
          assignment={editing}
          defaults={{ lessonId: lesson.id }}
        />
      ) : null}
      {submitting ? (
        <AssignmentSubmitDialog
          open
          onOpenChange={(o) => !o && setSubmitting(null)}
          assignment={submitting}
        />
      ) : null}
    </div>
  );
}

/* ---------------- 4. Test ---------------- */
function TestSection({ lesson }: Props) {
  const canManage = useAuthStore((s) => s.hasPermission(PERMISSION.QUIZZES_MANAGE));
  return canManage ? <TeacherTests lesson={lesson} /> : <StudentTests lesson={lesson} />;
}

function StudentTests({ lesson }: Props) {
  const { data: quizzes, isLoading } = useQuery({
    queryKey: ['quizzes', 'by-lesson', lesson.id],
    queryFn: async () => {
      const r = await apiClient.get<{ data: QuizSummaryDto[] }>(`/my-quizzes/by-lesson/${lesson.id}`);
      return r.data.data;
    },
  });
  if (isLoading) return <Empty>Yuklanmoqda…</Empty>;
  if (!quizzes || quizzes.length === 0) return <Empty>Bu dars bo&apos;yicha hozircha test yo&apos;q.</Empty>;
  return (
    <Card className="p-5">
      <SectionTitle icon={GraduationCap}>Testlar</SectionTitle>
      <ul className="space-y-2">
        {quizzes.map((q) => (
          <li key={q.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 p-3">
            <div className="min-w-0 flex-1">
              <div className="font-medium text-foreground">{q.titleUz}</div>
              <div className="mt-1 text-xs text-muted-foreground">
                {q.questionCount} ta savol · o&apos;tish chegarasi {q.passPercent}%
              </div>
            </div>
            <Button size="sm" asChild>
              <Link href={`/monitoring/tests/${q.id}`}>Testni boshlash</Link>
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function TeacherTests({ lesson }: Props) {
  return (
    <Card className="p-5">
      <SectionTitle icon={GraduationCap}>Test</SectionTitle>
      <LessonTestEditor lessonId={lesson.id} />
    </Card>
  );
}
