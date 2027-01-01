import { ASK_UPDATES, SWITCH_NOW, UPDATED_PARAM } from './pwa-messages';

/**
 * Service Worker の登録と、新しい版への切り替え（REL-02・UX-33。設計 11.3。ADR 0043）。本番のビルドだけで使う。
 * 新しい版は裏で取って待たせ、開いた直後かホームにいるときだけ切り替えて、画面を開き直す。対局中は切り替えない。
 * 前の版のままだと、本番から消えた前のモデルや実行環境を取りに行って失敗する。
 */
export interface PwaDeps {
  readonly sw: ServiceWorkerContainer;
  readonly reload: () => void;
}

export class AppUpdates {
  private reg: ServiceWorkerRegistration | undefined;
  private home = false;
  private asked = false;

  constructor(private readonly deps: PwaDeps) {}

  async start(url = '/sw.js'): Promise<void> {
    const { sw, reload } = this.deps;
    sw.addEventListener('message', (e: MessageEvent<unknown>) => {
      if (e.data === ASK_UPDATES) e.ports[0]?.postMessage(true);
    });
    sw.startMessages();
    // 自分で頼んだときだけ開き直す（初めて入ったときに受け持たれるのは、切り替えではない）
    sw.addEventListener('controllerchange', () => {
      if (!this.asked) return;
      this.asked = false;
      reload();
    });
    const reg = await sw.register(url, { type: 'module', scope: '/' });
    this.reg = reg;
    reg.addEventListener('updatefound', () => {
      const next = reg.installing;
      next?.addEventListener('statechange', () => {
        if (next.state === 'installed' && this.home) this.switch();
      });
    });
    // 前に開いたときに取り終わっていた
    this.switch();
  }

  /** 開いている画面が変わった。 */
  screen(location: string): void {
    this.home = location === '/';
    if (this.home) this.switch();
  }

  /** 新しい版があるか確かめ、あれば裏で取っておく（モデルを取れなかったとき）。 */
  async check(): Promise<void> {
    await this.reg?.update();
  }

  /** ほかの画面も開いていれば、Service Worker は切り替えない（そちらが対局中かもしれない）。 */
  private switch(): void {
    if (!this.reg?.waiting || !this.deps.sw.controller) return;
    this.asked = true;
    this.reg.waiting.postMessage(SWITCH_NOW);
  }
}

/** Service Worker が付けた印を、アドレスから消す。 */
export function cleanAddress(loc: Location = location, hist: History = history): void {
  const url = new URL(loc.href);
  if (!url.searchParams.has(UPDATED_PARAM)) return;
  url.searchParams.delete(UPDATED_PARAM);
  hist.replaceState(hist.state, '', url.pathname + url.search + url.hash);
}

/** Service Worker を使えないブラウザと、本番でないビルドでは何もしない。 */
export const appUpdates: Pick<AppUpdates, 'start' | 'screen' | 'check'> =
  import.meta.env.PROD && typeof navigator !== 'undefined' && 'serviceWorker' in navigator
    ? new AppUpdates({ sw: navigator.serviceWorker, reload: () => location.reload() })
    : { start: () => Promise.resolve(), screen: () => undefined, check: () => Promise.resolve() };
