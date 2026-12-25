/// <reference lib="webworker" />
import { chibiTtsModels, loadChibiTts, type ChibiTts } from '@withub-project/witcore/chibi/tts';
import { speakingSpeed, type CharacterVoice } from '@domain/voice/cast';
import { READINGS } from '@domain/voice/readings';
import { shapeVoice } from '@domain/voice/shape';
import { exposeWorkerApi, transfer } from './client';
import { VOICE_CACHE } from './model-cache';
import { ModelStore, type OnProgress } from './model-store';

/**
 * voice Worker（UX-25。ADR 0038）。CPU のセリフを、キャラごとの声にする。
 * モデル（witcore/chibi/tts。約10MB）はアプリと同じサイトから取り、文も声も端末の外へ出さない。
 */
export interface VoiceClip {
  /** モノラル・[-1,1]。 */
  readonly audio: Float32Array<ArrayBuffer>;
  readonly sampleRate: number;
}

const store = new ModelStore(self.location.origin, chibiTtsModels, VOICE_CACHE);
let tts: ChibiTts | undefined;

export const voiceApi = {
  /** 使えるようにするのに、あと何バイト取るか。 */
  async status(): Promise<{ readonly downloadBytes: number }> {
    return { downloadBytes: (await store.missing()).reduce((n, f) => n + f.size, 0) };
  },
  /** モデルを取り（端末にあれば取らない）、読み込む。失敗したらもう一度呼べる。 */
  async prepare(onProgress: OnProgress): Promise<void> {
    if (tts) return;
    await store.download(onProgress);
    tts = await loadChibiTts({ loadModel: (f) => store.read(f) });
  },
  /** 声にする。鳴らすときは `voice.size` を再生の速さに掛ける。 */
  speak(text: string, voice: CharacterVoice): VoiceClip {
    if (!tts) throw new Error('voice Worker が初期化されていない（prepare を先に呼ぶ）');
    const raw = tts.speak(text, { voice: voice.voice, speed: speakingSpeed(voice), words: READINGS });
    const audio = shapeVoice(raw.audio, raw.sampleRate, voice);
    return transfer({ audio, sampleRate: raw.sampleRate }, [audio.buffer]);
  },
};

export type VoiceApi = typeof voiceApi;

exposeWorkerApi(voiceApi);
