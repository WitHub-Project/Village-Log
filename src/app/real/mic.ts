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

export function micErrorText(e: unknown): string {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return 'マイクの利用が許可されていません。ブラウザの設定で許可してください';
  if (name === 'NotFoundError') return 'マイクが見つかりません';
  if (name === 'NotReadableError') return 'マイクをほかのアプリが使っているため、開けません';
  return 'マイクを開けませんでした';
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
    throw new Error(micErrorText(e), { cause: e });
  }
  let ctx: AudioContext | undefined;
  try {
    const c = connect(stream);
    ctx = c.ctx;
    await ctx.audioWorklet.addModule('/worklets/capture.js');
    const node = new AudioWorkletNode(ctx, 'village-log-capture', { numberOfOutputs: 1, channelCount: 1 });
    const channel = new MessageChannel();
    node.port.postMessage({ port: channel.port1 }, [channel.port1]);
    // 出力につながないと動かないブラウザがある。Worklet は音を出さないので無音のまま
    c.source.connect(node).connect(ctx.destination);
    await ctx.resume();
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
    throw new Error('マイクを開けませんでした', { cause: e });
  }
}
