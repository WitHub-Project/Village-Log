/**
 * マイクの取り込み（REAL-11。設計 5.1・11.4）。マイク → AudioWorklet（16kHz・モノラル）→ speech Worker。
 * 開いている間も、押していない間の音は Worklet が捨てる。画面が隠れたら閉じ、次に押したときに開き直す。
 */
export interface Mic {
  /** speech Worker に渡す口（1回だけ渡す）。 */
  readonly port: MessagePort;
  readonly alive: boolean;
  begin(n: number): void;
  end(n: number): void;
  close(): void;
}

/** ブラウザが返した理由（「InvalidStateError: …」）。端末でしか起きない失敗を、利用者から教えてもらうため。 */
const reason = (e: unknown): string => {
  if (!(e instanceof Error)) return String(e);
  return e.name === 'Error' ? e.message : `${e.name}: ${e.message}`;
};

/** 上限までに終わらなかった。 */
class SlowError extends Error {}

/**
 * マイクを開けなかった。retry はすぐもう一度試せば開けるかもしれないもの。許可がない・マイクがない・
 * 上限まで返事がない（重ねて待たせない。次に押したときに開き直す）は除く。
 */
export class MicError extends Error {
  readonly retry: boolean;
  constructor(cause: unknown) {
    super(micErrorText(cause), { cause });
    const name = cause instanceof DOMException ? cause.name : '';
    this.retry =
      !(cause instanceof SlowError) && !['NotAllowedError', 'SecurityError', 'NotFoundError'].includes(name);
  }
}

/** 音の入口を動かすのに待つ上限。iPhone は、返事のないまま動かないことがある。 */
export const START_LIMIT_MS = 2500;
/** 開き直すまでの間。閉じたばかりのマイクは、端末の片付けが終わるまで開けないことがある。 */
export const RETRY_WAIT_MS = 300;

/** 上限までに終わらなければ失敗にする。 */
export async function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SlowError('音の入口が動きません')), ms);
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** 開けなければ、少し待って1回だけ開き直す（UX-34）。 */
export async function openAgain(open: () => Promise<Mic>, waitMs = RETRY_WAIT_MS): Promise<Mic> {
  try {
    return await open();
  } catch (e) {
    if (!(e instanceof MicError) || !e.retry) throw e;
    await new Promise((r) => setTimeout(r, waitMs));
    return open();
  }
}

export function micErrorText(e: unknown): string {
  const name = e instanceof DOMException ? e.name : '';
  // iOS 26 は、許可してあってもこの理由で開けなくなることがある（WebKit 319706）。読み直しでは直らない
  if (e instanceof Error && e.message.includes('AVAudioSession'))
    return 'iPhone・iPad のマイクが止まっています。アプリとブラウザを完全に終了して、開き直してください';
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return `マイクの利用が許可されていません。ブラウザの設定で許可してください。${reason(e)}`;
  if (name === 'NotFoundError') return 'マイクが見つかりません';
  if (name === 'NotReadableError') return 'マイクをほかのアプリが使っているため、開けません';
  return `マイクを開けませんでした。${reason(e)}`;
}

function connect(stream: MediaStream): { ctx: AudioContext; source: MediaStreamAudioSourceNode } {
  let ctx = new AudioContext({ sampleRate: 16000, latencyHint: 'interactive' });
  try {
    return { ctx, source: ctx.createMediaStreamSource(stream) };
  } catch {
    // Firefox はマイクと違う周波数の AudioContext につなげない。Worklet の中で16kHzにする
    void ctx.close();
    ctx = new AudioContext({ latencyHint: 'interactive' });
    return { ctx, source: ctx.createMediaStreamSource(stream) };
  }
}

export async function openMic(): Promise<Mic> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (e) {
    throw new MicError(e);
  }
  let ctx: AudioContext | undefined;
  try {
    const c = connect(stream);
    ctx = c.ctx;
    await within(ctx.audioWorklet.addModule('/worklets/capture.js'), START_LIMIT_MS);
    const node = new AudioWorkletNode(ctx, 'village-log-capture', { numberOfOutputs: 1, channelCount: 1 });
    const channel = new MessageChannel();
    node.port.postMessage({ port: channel.port1 }, [channel.port1]);
    // 出力につながないと動かないブラウザがある。Worklet は音を出さないので無音のまま
    c.source.connect(node).connect(ctx.destination);
    await within(ctx.resume(), START_LIMIT_MS);
    const live = ctx;
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      document.removeEventListener('visibilitychange', onHidden);
      node.port.postMessage({ close: true });
      node.disconnect();
      for (const t of stream.getTracks()) t.stop();
      void live.close().catch(() => undefined);
    };
    const onHidden = () => {
      if (document.visibilityState === 'hidden') close();
    };
    document.addEventListener('visibilitychange', onHidden);
    return {
      port: channel.port2,
      get alive() {
        return (
          !closed && live.state === 'running' && stream.getAudioTracks().every((t) => t.readyState === 'live')
        );
      },
      begin: (n) => node.port.postMessage({ begin: n }),
      end: (n) => node.port.postMessage({ end: n }),
      close,
    };
  } catch (e) {
    for (const t of stream.getTracks()) t.stop();
    void ctx?.close().catch(() => undefined);
    throw new MicError(e);
  }
}
