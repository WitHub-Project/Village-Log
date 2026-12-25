import { chibiTtsModels } from '@withub-project/witcore/chibi/tts';
import { load, type Speaker } from 'chibi-runtime/tts';
import { load as loadReader } from 'chibi-runtime/yomi';
import { speakingPitch, speakingSpeed, type CharacterVoice } from '@domain/voice/cast';
import { deliver, stretchTail } from '@domain/voice/delivery';
import { READINGS } from '@domain/voice/readings';
import { finishVoice } from '@domain/voice/shape';

/**
 * セリフを声にする（UX-26。ADR 0039）。witcore の `speak` は高さと抑揚を渡せないので、その下の chibi-runtime を
 * 直に使う。モデルのファイルは witcore の一覧（chibiTtsModels）のもの。
 */
export type ReadModel = (f: (typeof chibiTtsModels)[number]) => Promise<Uint8Array<ArrayBuffer>>;

export async function openVoices(read: ReadModel): Promise<Speaker> {
  const [voice, yomi, words] = await Promise.all(
    ['chibi-tts', 'chibi-yomi', 'chibi-yomi-words'].map((id) =>
      read(chibiTtsModels.find((f) => f.id === id)!),
    ),
  );
  // reader と words を渡さないと、chibi-runtime が外のサーバーへ取りに行く
  const reader = await loadReader(yomi, { words: new TextDecoder().decode(words) });
  return load(voice, { reader });
}

/** 声にする。鳴らすときは `voice.size` を再生の速さに掛ける。 */
export function speakLine(tts: Speaker, line: string, voice: CharacterVoice): Float32Array<ArrayBuffer> {
  const index = tts.voices.indexOf(voice.voice);
  if (index < 0) throw new Error(`声がない: ${voice.voice}`);
  const none = new Float32Array(0);
  const names = tts.synthesizer.symbols();
  const parts = deliver(line, voice.mood).flatMap((d) =>
    tts.utterances(d.text, { words: READINGS }).map((u) => {
      const symbols = u.ids.map((id) => names[id]!);
      return tts.synthesizer.synthesize(
        Uint32Array.from(u.ids),
        Uint32Array.from(u.stress),
        index,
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
