import type {
  ChatStudentDto,
  AiDockDto,
  AiFileDto,
  AiStatusDto,
  AiStreamEvent,
  AskQuestionInput,
  InboxDto,
  InboxQuery,
  MyQuestionDto,
  MyQuestionsDto,
  StreamMessageInput,
  TeacherStatusDto,
} from '@eco/shared';

import { env } from '@/shared/config/env';
import { ApiError, apiClient, refreshAuthSession } from '@/shared/lib/api-client';
import { useAuthStore } from '@/shared/stores/auth-store';

interface Envelope<T> {
  data: T;
}

export const assistantApi = {
  async status(signal?: AbortSignal): Promise<AiStatusDto> {
    const { data } = await apiClient.get<Envelope<AiStatusDto>>('/chatbot/status', { signal });
    return data.data;
  },
  async dock(signal?: AbortSignal): Promise<AiDockDto> {
    const { data } = await apiClient.get<Envelope<AiDockDto>>('/chatbot/dock', { signal });
    return data.data;
  },
  /** Suhbatni tozalash — yumshoq o'chirish (kunlik limit tiklanmaydi). */
  async clear(conversationId: string): Promise<void> {
    await apiClient.delete(`/chatbot/conversations/${conversationId}`);
  },
  async lock(quizId: string, started: boolean): Promise<void> {
    await apiClient.post('/chatbot/test-lock', { quizId, started });
  },
  async unlock(): Promise<void> {
    await apiClient.delete('/chatbot/test-lock');
  },
};

/** Yordam oynasiga fayl (2 MB gacha) — yuklanish foizi bilan. */
export async function uploadChatFile(file: File, onProgress?: (pct: number) => void): Promise<AiFileDto> {
  const form = new FormData();
  form.append('file', file);
  const { data } = await apiClient.post<Envelope<AiFileDto>>('/chatbot/files', form, {
    timeout: 120_000,
    onUploadProgress: (e) => onProgress?.(e.total ? Math.round((e.loaded / e.total) * 100) : 0),
  });
  return data.data;
}

export const questionsApi = {
  async mine(signal?: AbortSignal): Promise<MyQuestionsDto> {
    return (await apiClient.get<Envelope<MyQuestionsDto>>('/questions/mine', { signal })).data.data;
  },
  async seen(): Promise<void> {
    await apiClient.post('/questions/mine/seen');
  },
  async teacher(signal?: AbortSignal): Promise<TeacherStatusDto | null> {
    return (await apiClient.get<Envelope<{ teacher: TeacherStatusDto | null }>>('/questions/teacher', { signal })).data
      .data.teacher;
  },
  async ask(input: Partial<AskQuestionInput>): Promise<MyQuestionDto> {
    return (await apiClient.post<Envelope<MyQuestionDto>>('/questions', input)).data.data;
  },
  async inbox(status: InboxQuery['status'], signal?: AbortSignal): Promise<InboxDto> {
    return (await apiClient.get<Envelope<InboxDto>>('/questions/inbox', { params: { status }, signal })).data.data;
  },
  async openCount(signal?: AbortSignal): Promise<number> {
    return (await apiClient.get<Envelope<{ open: number }>>('/questions/inbox/count', { signal })).data.data.open;
  },
  /** Ustoz hali ko'rmagan savollar (menyudagi «PedResearch Lab chat» belgisi uchun). */
  async unreadCount(signal?: AbortSignal): Promise<number> {
    return (await apiClient.get<Envelope<{ unread: number }>>('/questions/inbox/count', { signal })).data.data.unread;
  },
  async reply(id: string, reply: string): Promise<void> {
    await apiClient.post(`/questions/${id}/reply`, { reply });
  },
  /** Ustoz talabaga o'zi yozadi (savolsiz). */
  async message(studentId: string, text: string): Promise<void> {
    await apiClient.post('/questions/message', { studentId, text });
  },
  async student(id: string, signal?: AbortSignal): Promise<ChatStudentDto> {
    return (await apiClient.get<Envelope<ChatStudentDto>>(`/questions/student/${id}`, { signal })).data.data;
  },
  async draft(id: string): Promise<string> {
    return (await apiClient.post<Envelope<{ draft: string }>>(`/questions/${id}/draft`, {}, { timeout: 90_000 })).data
      .data.draft;
  },
};

/** Xato matni (problem+json sarlavhasi yoki umumiy). */
export function errorText(err: unknown): string {
  if (err instanceof ApiError) return err.problem.detail ?? err.problem.title;
  return 'Xatolik yuz berdi. Qayta urinib ko‘ring';
}

export interface StreamHandlers {
  onMeta?: (e: Extract<AiStreamEvent, { t: 'meta' }>) => void;
  onDelta: (text: string) => void;
}

async function post(body: StreamMessageInput, signal: AbortSignal, token: string | null) {
  return fetch(`${env.NEXT_PUBLIC_API_URL}/chatbot/stream`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      'X-Requested-With': 'XMLHttpRequest',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    credentials: 'include',
    body: JSON.stringify(body),
    signal,
    cache: 'no-store',
  });
}

/**
 * Savolni yuborib, javobni SSE oqimidan bo'lak-bo'lak o'qiydi. Oqim boshlanmasdan
 * oldingi xato (403 test, 429 limit, 503 AI ulanmagan) — `ApiError`; oqim ichidagi
 * `{t:'error'}` ham `ApiError` bo'lib tashlanadi. To'xtatilsa — AbortError.
 */
export async function streamAssistant(
  body: StreamMessageInput,
  handlers: StreamHandlers,
  signal: AbortSignal,
): Promise<void> {
  let res: Response;
  try {
    res = await post(body, signal, useAuthStore.getState().accessToken);
    if (res.status === 401) {
      const fresh = await refreshAuthSession().catch(() => null);
      if (fresh) res = await post(body, signal, fresh.accessToken);
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError({ title: 'Server bilan aloqa yo‘q. Internetni tekshiring', status: 0 });
  }

  if (!res.ok || !res.body || !res.headers.get('content-type')?.includes('text/event-stream')) {
    type Problem = { title?: string; detail?: string; status?: number };
    const problem = (await res.json().catch(() => null)) as Problem | null;
    const title =
      res.status === 429 && !problem?.title
        ? 'Juda ko‘p so‘rov. Bir daqiqadan so‘ng qayta urinib ko‘ring'
        : (problem?.detail ?? problem?.title ?? 'AI javob bera olmadi. Birozdan so‘ng qayta urinib ko‘ring');
    throw new ApiError({ title, status: res.status });
  }

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i = buf.indexOf('\n\n');
    while (i >= 0) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      i = buf.indexOf('\n\n');
      const line = chunk.split('\n').find((l) => l.startsWith('data: '));
      if (!line) continue;
      const ev = JSON.parse(line.slice(6)) as AiStreamEvent;
      if (ev.t === 'meta') handlers.onMeta?.(ev);
      else if (ev.t === 'delta') handlers.onDelta(ev.text);
      else if (ev.t === 'error') throw new ApiError({ title: ev.message, status: 502 });
      else if (ev.t === 'done') return;
    }
  }
}

/** Test sahifasi dock'ga xabar beradi: ochiq test (started — javob belgilana boshlangan) yoki null. */
export const TEST_EVENT = 'eco-test';
/** Yordam oynasini tashqaridan ochish: `openHelp('teacher')`. */
export const OPEN_HELP_EVENT = 'eco-open-help';
export function openHelp(tab: 'ai' | 'teacher' = 'ai') {
  window.dispatchEvent(new CustomEvent<'ai' | 'teacher'>(OPEN_HELP_EVENT, { detail: tab }));
}
export type TestState = { quizId: string; started: boolean } | null;
export function announceTest(state: TestState) {
  window.dispatchEvent(new CustomEvent<TestState>(TEST_EVENT, { detail: state }));
}
