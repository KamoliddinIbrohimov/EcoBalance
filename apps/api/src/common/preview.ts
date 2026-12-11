import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * «Talaba ko'rinishi»: o'qituvchi `X-Student-Preview: <groupId>`
 * sarlavhasi bilan so'rov yuborsa, so'rov shu guruh talabasi nomidan (faqat
 * ko'rish uchun) bajariladi. Soxta foydalanuvchi yaratilmaydi — guruh
 * a'zoligini so'raydigan joylar shu konteksdan guruhni oladi.
 */
export const PREVIEW_HEADER = 'x-student-preview';

export interface PreviewState {
  userId: string;
  groupId: string;
}

interface RequestStore {
  preview?: PreviewState;
}

export const requestStore = new AsyncLocalStorage<RequestStore>();

/** Express middleware: har so'rovga bo'sh kontekst. */
export function requestContext(_req: unknown, _res: unknown, next: () => void) {
  requestStore.run({}, next);
}

export function setPreview(state: PreviewState) {
  const store = requestStore.getStore();
  if (store) store.preview = state;
}

/** Shu foydalanuvchi hozir talaba ko'rinishida bo'lsa — guruh ID'si. */
export function previewGroupOf(userId: string): string | undefined {
  const p = requestStore.getStore()?.preview;
  return p && p.userId === userId ? p.groupId : undefined;
}

/** Ko'rish rejimida ham ruxsat etilgan yozuvlar: AI yordamchi va dars ko'rish belgisi. */
const PREVIEW_WRITES = [
  /^\/api\/v1\/chatbot\/(stream|conversations|test-lock)(\/|$)/,
  /^\/api\/v1\/lessons\/[^/]+\/(progress|heartbeat)$/,
  /^\/api\/v1\/questions\/mine\/seen$/,
];

export function previewWriteAllowed(method: string, path: string): boolean {
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  return PREVIEW_WRITES.some((re) => re.test(path));
}
