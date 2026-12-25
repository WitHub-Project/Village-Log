import { chibiTtsModels } from '@withub-project/witcore/chibi/tts';
import { load, type Speaker } from 'chibi-runtime/tts';
import { load as loadReader } from 'chibi-runtime/yomi';
import { speakingPitch, speakingSpeed, type CharacterVoice } from '@domain/voice/cast';
import { deliver, stretchTail } from '@domain/voice/delivery';
import { READINGS } from '@domain/voice/readings';
import { finishVoice } from '@domain/voice/shape';
import { withSpeaker } from '@domain/voice/speaker';

/**
 * セリフを声にする（UX-26・UX-28。ADR 0039・0040）。witcore の `speak` は高さと抑揚を渡せないので、その下の
 * chibi-runtime を直に使う。モデルのファイルは witcore の一覧（chibiTtsModels）のもの。
 */
export type ReadModel = (f: (typeof chibiTtsModels)[number]) => Promise<Uint8Array<ArrayBuffer>>;

export interface Voices {
  /** 声にする。鳴らすときは `voice.size` を再生の速さに掛ける。 */
  speak(line: string, voice: CharacterVoice): Promise<VoiceAudio>;
}
/** モノラル・[-1,1]。 */
export interface VoiceAudio {
  readonly audio: Float32Array<ArrayBuffer>;
  readonly sampleRate: number;
}

export async function openVoices(read: ReadModel): Promise<Voices> {
  const [model, yomi, words] = await Promise.all(
    ['chibi-tts', 'chibi-yomi', 'chibi-yomi-words'].map((id) =>
      read(chibiTtsModels.find((f) => f.id === id)!),
    ),
  );
  // reader と words を渡さないと、chibi-runtime が外のサーバーへ取りに行く
  const reader = await loadReader(yomi, { words: new TextDecoder().decode(words) });
  /** 個性を書き換えたモデル（1人約3MB）。話した人の分だけ持つ。 */
  const cast = new Map<string, Promise<Speaker>>();
  const speakerOf = (v: CharacterVoice) => {
    const key = [v.blend, v.breath, v.clarity, v.rough, v.quirk].join();
    let speaker = cast.get(key);
    if (!speaker) {
      speaker = load(withSpeaker(model!, v), { reader });
      cast.set(key, speaker);
      speaker.catch(() => cast.delete(key));
    }
    return speaker;
  };
  return {
    async speak(line, voice) {
      const speaker = await speakerOf(voice);
      return { audio: speakLine(speaker, line, voice), sampleRate: speaker.sampleRate };
    },
  };
}

function speakLine(tts: Speaker, line: string, voice: CharacterVoice): Float32Array<ArrayBuffer> {
  const none = new Float32Array(0);
  const names = tts.synthesizer.symbols();
  const parts = deliver(line, voice.mood).flatMap((d) =>
    tts.utterances(d.text, { words: READINGS }).map((u) => {
      const symbols = u.ids.map((id) => names[id]!);
      return tts.synthesizer.synthesize(
        Uint32Array.from(u.ids),
        Uint32Array.from(u.stress),
        0,
        speakingSpeed(voice) * d.speed,
        speakingPitch(voice) + d.lift,
        voice.range * d.range,
        0,
        none,
        none,
        (frames) => Uint32Array.from(stretchTail(symbols, frames, voice.tail)),
      );
    }),
  );
  if (parts.length === 0) throw new Error('読むところがない');
  const audio = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    audio.set(p, at);
    at += p.length;
  }
  finishVoice(audio, tts.sampleRate, voice);
  return audio;
}
