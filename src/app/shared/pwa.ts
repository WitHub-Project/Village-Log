/**
 * Service Worker の登録（REL-02）。本番のビルドだけで登録し、更新は次の起動で切り替える（設計 11.3）。
 * 新しい版が待っているかは画面で「次の起動で更新」と出すために返す。
 */
export interface PwaStatus {
  readonly registered: boolean;
  /** 新しい版が待っている（次の起動で切り替わる）。 */
  readonly updateWaiting: boolean;
}

export async function registerServiceWorker(nav: Navigator = navigator, url = '/sw.js'): Promise<PwaStatus> {
  if (!('serviceWorker' in nav)) return { registered: false, updateWaiting: false };
  const reg = await nav.serviceWorker.register(url, { type: 'module', scope: '/' });
  return { registered: true, updateWaiting: reg.waiting !== null };
}
