import type { VoiceClip } from '@workers/voice.worker';

/** 声を鳴らす口（UX-25）。1度に1つだけ鳴らす。 */
export interface VoiceOutput {
  /** 画面を押した操作の中で呼ぶ（それまで音を出せないブラウザがある）。 */
  unlock(): void;
  /** 鳴らす。rate は再生の速さの倍率。終わるか、止めるか、音を出せないと分かると解決する。 */
  play(clip: VoiceClip, rate: number): Promise<void>;
  stop(): void;
  close(): void;
}

/** 音を出せるようになるのを待つ長さ。画面を押すまで音を出せないとき、議論を待たせ続けない。 */
const RESUME_MS = 1000;

export function openVoiceOutput(resumeMs = RESUME_MS): VoiceOutput {
  let ctx: AudioContext | undefined;
  let finish: (() => void) | undefined;
  const context = () => (ctx ??= new AudioContext());
  // 電話などで止められたあとも、次に押したときか鳴らすときに戻す
  const resume = () => {
    const c = context();
    if (c.state !== 'running') void c.resume().catch(() => undefined);
    return c;
  };
  return {
    unlock: () => void resume(),
    play(clip, rate) {
      finish?.();
      const c = resume();
      const buffer = c.createBuffer(1, clip.audio.length, clip.sampleRate);
      buffer.copyToChannel(clip.audio, 0);
      const source = c.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = rate;
      source.connect(c.destination);
      return new Promise((resolve) => {
        // 止まっている AudioContext では onended が来ないので、止めたときはこちらで終える
        const end = () => {
          if (finish !== end) return;
          finish = undefined;
          source.onended = null;
          source.stop();
          source.disconnect();
          resolve();
        };
        finish = end;
        source.onended = end;
        source.start();
        if (c.state !== 'running')
          setTimeout(() => {
            if (c.state !== 'running') end();
          }, resumeMs);
      });
    },
    stop: () => finish?.(),
    close() {
      finish?.();
      void ctx?.close().catch(() => undefined);
      ctx = undefined;
    },
  };
}
