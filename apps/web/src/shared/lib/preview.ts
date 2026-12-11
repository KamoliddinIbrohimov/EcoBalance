/**
 * «Talaba ko'rinishi»: ustoz sahifasi ilovani `eco-preview:<groupId>` nomli
 * iframe ichida ochadi. Iframe ichidagi ilova:
 *   • har so'rovga `X-Student-Preview` sarlavhasini qo'shadi (server so'rovni
 *     shu guruh talabasi nomidan, faqat ko'rish uchun bajaradi);
 *   • tokenni o'zi yangilamaydi — ota oynadan oladi (refresh cookie aylanishi
 *     ikki joyda bir vaqtda ketmasin);
 *   • chiqish tugmasi serverdagi sessiyani yopmaydi.
 */
export const PREVIEW_HEADER = 'X-Student-Preview';
const PREFIX = 'eco-preview:';

export function previewFrameName(groupId: string) {
  return `${PREFIX}${groupId}`;
}

/** Iframe ichida bo'lsak — guruh ID'si, aks holda null. */
export function previewGroupId(): string | null {
  if (typeof window === 'undefined' || window.self === window.top) return null;
  return window.name.startsWith(PREFIX) ? window.name.slice(PREFIX.length) : null;
}

/** Ota oyna (ko'rish sahifasi) shu obyektni `window.__ecoPreviewAuth` sifatida beradi. */
export interface PreviewAuthBridge {
  /** Joriy access token (bo'lmasa yangilab beradi). */
  token(): Promise<string>;
  /** Token eskirgan — majburan yangilash. */
  refresh(): Promise<string>;
}

type BridgeWindow = Window & { __ecoPreviewAuth?: PreviewAuthBridge };

export function exposePreviewBridge(bridge: PreviewAuthBridge | undefined) {
  (window as BridgeWindow).__ecoPreviewAuth = bridge;
}

export function parentBridge(): PreviewAuthBridge | null {
  try {
    return (window.parent as BridgeWindow).__ecoPreviewAuth ?? null;
  } catch {
    return null;
  }
}
