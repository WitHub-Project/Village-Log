/// <reference lib="webworker" />
import { chibiTtsModels } from '@withub-project/witcore/chibi/tts';
import type { CharacterVoice } from '@domain/voice/cast';
import { exposeWorkerApi, transfer } from './client';
import { VOICE_CACHE } from './model-cache';
import { ModelStore, type OnProgress } from './model-store';
import { openVoices, type VoiceAudio, type Voices } from './voice-engine';

/**
 * voice Worker（UX-25。ADR 0038）。CPU のセリフを、キャラごとの声にする。
 * モデル（witcore/chibi/tts。約10MB）はアプリと同じサイトから取り、文も声も端末の外へ出さない。
 */
export type VoiceClip = VoiceAudio;

const store = new ModelStore(self.location.origin, chibiTtsModels, VOICE_CACHE);
let voices: Voices | undefined;

export const voiceApi = {
  /** 使えるようにするのに、あと何バイト取るか。 */
  async status(): Promise<{ readonly downloadBytes: number }> {
    return { downloadBytes: (await store.missing()).reduce((n, f) => n + f.size, 0) };
  },
  /** モデルを取り（端末にあれば取らない）、読み込む。失敗したらもう一度呼べる。 */
  async prepare(onProgress: OnProgress): Promise<void> {
    if (voices) return;
    await store.download(onProgress);
    voices = await openVoices((f) => store.read(f));
  },
  /** 声にする。鳴らすときは `voice.size` を再生の速さに掛ける。 */
  async speak(text: string, voice: CharacterVoice): Promise<VoiceClip> {
    if (!voices) throw new Error('voice Worker が初期化されていない（prepare を先に呼ぶ）');
    const clip = await voices.speak(text, voice);
    return transfer(clip, [clip.audio.buffer]);
  },
};

export type VoiceApi = typeof voiceApi;

exposeWorkerApi(voiceApi);
