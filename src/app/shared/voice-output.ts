import type { VoiceClip } from '@workers/voice.worker';

/** 声を鳴らす口（UX-25）。1度に1つだけ鳴らす。 */
export interface VoiceOutput {
  /** 画面を押した操作の中で呼ぶ（それまで音を出せないブラウザがある）。音の出口が止まっていれば作り直す。 */
  unlock(): void;
  /**
   * 鳴らす。rate は再生の速さの倍率。終わるか止めると true、音の出口が動いていなければ false で解決する。
   * false のときは、次に画面を押したとき（unlock）に出口を作り直す。
   */
  play(clip: VoiceClip, rate: number): Promise<boolean>;
  stop(): void;
  close(): void;
}

/** 鳴らし始めてから、音の出口が動いているかを見るまでの長さ。 */
const CHECK_MS = 1000;

export function openVoiceOutput(checkMs = CHECK_MS): VoiceOutput {
  let ctx: AudioContext | undefined;
  /** 音の出口が動いていない。iPhone は、画面を離れて戻ると、起こしても動かない出口を残すことがある（UX-27）。 */
  let stuck = false;
  let finish: ((played: boolean) => void) | undefined;
  const drop = () => {
    void ctx?.close().catch(() => undefined);
    ctx = undefined;
    stuck = false;
  };
  const resume = () => {
    const c = (ctx ??= new AudioContext());
    if (c.state !== 'running') void c.resume().catch(() => undefined);
    return c;
  };
  return {
    unlock() {
      // 'interrupted' は、電話や画面を離れたことで iPhone が止めた状態
      if (stuck || (ctx?.state as string | undefined) === 'interrupted') drop();
      resume();
    },
    play(clip, rate) {
      finish?.(true);
      const c = resume();
      const buffer = c.createBuffer(1, clip.audio.length, clip.sampleRate);
      buffer.copyToChannel(clip.audio, 0);
      const source = c.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = rate;
      source.connect(c.destination);
      return new Promise((resolve) => {
        // 止まっている出口では onended が来ないので、止めたときはこちらで終える
        const end = (played: boolean) => {
          if (finish !== end) return;
          finish = undefined;
          clearTimeout(check);
          source.onended = null;
          source.stop();
          source.disconnect();
          resolve(played);
        };
        const from = c.currentTime;
        // 「動いている」と答えながら時計が進まないこともあるので、時計も見る
        const check = setTimeout(() => {
          if (finish !== end || (c.state === 'running' && c.currentTime > from)) return;
          stuck = true;
          end(false);
        }, checkMs);
        finish = end;
        source.onended = () => end(true);
        source.start();
      });
    },
    stop: () => finish?.(true),
    close() {
      finish?.(true);
      drop();
    },
  };
}
