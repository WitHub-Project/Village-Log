import { effect, type ReadonlySignal } from '@preact/signals';

/**
 * 聞き取り中は画面を点けたまま保つ（REAL-10。仕様 3.3、Screen Wake Lock）。
 * 画面が隠れるとブラウザが外すので、戻ったら取り直す。使えない端末では何もしない。
 */
export interface WakeLockDeps {
  readonly wakeLock?: {
    request(
      type: 'screen',
    ): Promise<{ release(): Promise<void>; addEventListener?(t: 'release', f: () => void): void }>;
  };
  readonly doc: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;
}

export function keepAwake(active: ReadonlySignal<boolean>, deps?: WakeLockDeps): () => void {
  const d: WakeLockDeps = deps ?? {
    ...(typeof navigator !== 'undefined' && 'wakeLock' in navigator ? { wakeLock: navigator.wakeLock } : {}),
    doc: document,
  };
  if (!d.wakeLock) return () => undefined;
  const lock = d.wakeLock;
  let held: { release(): Promise<void> } | undefined;
  let want = false;
  let asking = false;

  const acquire = async () => {
    if (held || asking || !want || d.doc.visibilityState !== 'visible') return;
    asking = true;
    try {
      const s = await lock.request('screen');
      if (!want) {
        await s.release();
        return;
      }
      held = s;
      s.addEventListener?.('release', () => {
        if (held === s) held = undefined;
      });
    } catch {
      // 電池の節約モードなどで断られたら、そのまま使う
    } finally {
      asking = false;
    }
  };
  const release = () => {
    const h = held;
    held = undefined;
    if (h) void h.release().catch(() => undefined);
  };
  const onVisibility = () => {
    if (d.doc.visibilityState === 'visible') void acquire();
    else release();
  };
  d.doc.addEventListener('visibilitychange', onVisibility);
  const stop = effect(() => {
    want = active.value;
    if (want) void acquire();
    else release();
  });
  return () => {
    stop();
    want = false;
    release();
    d.doc.removeEventListener('visibilitychange', onVisibility);
  };
}
