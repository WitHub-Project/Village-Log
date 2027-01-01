import type { AudioSource } from '@withub-project/witcore/speech';

/** 取り込みの Worklet（public/worklets/capture.js）から届くもの。n は押した回の番号。 */
export type CaptureMessage = { readonly begin: number } | { readonly end: number } | Float32Array;

/** マイクは開いているのに、音が届かない（音がない、またはすべてゼロ）。 */
export const NO_SOUND = 'マイクの音が届いていません。もう一度押してください';

/** 「end」が届かないとき（マイクが止まったなど）に待つ上限。 */
export const END_TIMEOUT_MS = 1000;

/**
 * Worklet から MessagePort で届く音を、witcore の音声認識に渡す（REAL-11）。
 * 押す・離すは画面のスレッドが Worklet に直接伝え、ここは順番だけをそろえる:
 * 認識の用意より先に届いた音は溜めておき、離したときは「end」までの音を渡しきってから止める。
 * 音は渡した後と捨てるときにゼロで埋める（設計 11.4）。
 */
export class PortAudio implements AudioSource {
  #port: MessagePort | undefined;
  #onFrame: ((samples: Float32Array) => void) | undefined;
  #pending: Float32Array[] = [];
  #want = 0;
  #receiving = 0;
  #ended = 0;
  #stopped = 0;
  #onEnd: (() => void) | undefined;
  #sound = false;

  constructor(private readonly timeoutMs = END_TIMEOUT_MS) {}

  attach(port: MessagePort): void {
    this.#port?.close();
    this.#port = port;
    port.onmessage = (e: MessageEvent<CaptureMessage>) => this.#receive(e.data);
  }

  /** この回に、無音（すべてゼロ）でない音が届いたか。 */
  get sound(): boolean {
    return this.#sound;
  }

  /** 次に始める回の番号。 */
  expect(n: number): void {
    this.#want = n;
    this.#sound = false;
  }

  start(onFrame: (samples: Float32Array) => void): void {
    this.#onFrame = onFrame;
    if (this.#receiving !== this.#want) return;
    for (const f of this.#pending.splice(0)) this.#feed(f);
  }

  async stop(): Promise<void> {
    if (this.#ended < this.#want)
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, this.timeoutMs);
        this.#onEnd = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    this.#onEnd = undefined;
    this.#onFrame = undefined;
    this.#stopped = this.#want;
    this.#drop();
  }

  close(): void {
    this.#port?.close();
    this.#port = undefined;
    this.#onFrame = undefined;
    this.#drop();
  }

  #receive(m: CaptureMessage): void {
    if (m instanceof Float32Array) {
      if (this.#receiving <= this.#stopped) m.fill(0);
      else if (this.#onFrame && this.#receiving === this.#want) this.#feed(m);
      else this.#pending.push(m);
    } else if ('begin' in m) {
      this.#drop();
      this.#receiving = m.begin;
    } else {
      this.#ended = m.end;
      if (m.end >= this.#want) this.#onEnd?.();
    }
  }

  #feed(f: Float32Array): void {
    this.#sound ||= f.some((x) => x !== 0);
    this.#onFrame?.(f);
    f.fill(0);
  }

  #drop(): void {
    for (const f of this.#pending.splice(0)) f.fill(0);
  }
}
