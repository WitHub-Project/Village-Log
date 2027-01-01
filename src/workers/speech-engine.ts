import * as ort from 'onnxruntime-web/wasm';
import { loadChibiAsrV2 } from '@withub-project/witcore/chibi/asr-v2';
import { SileroVad, VAD_WINDOW, type AudioSource } from '@withub-project/witcore/speech';
import type { SpeechEngine } from '@domain/ports/witcore';
import type { ModelStore } from './model-store';
import { PressEngine, type PressModels } from './press-engine';
import { vadModel } from './speech-models';

/**
 * 本物の音声認識（REAL-13。ADR 0042）。発話区間の検出（Silero VAD）で話し声を切り出し、chibi-asr-v2 で文字にする。
 * 推論の実行環境が大きいので、speech Worker が使うときだけ読み込む。
 */
ort.env.wasm.numThreads = 1;
ort.env.logLevel = 'error';

export async function loadModels(read: ModelStore['read'], hints: readonly string[]): Promise<PressModels> {
  const vad = await SileroVad.create(ort, await read(vadModel));
  const asr = await loadChibiAsrV2({ loadModel: read });
  const options = { words: hints };
  // 準備運転。動かない端末では、話したあとではなく、ここで分かるようにする
  await vad.process(new Float32Array(VAD_WINDOW));
  vad.reset();
  await asr.transcribe(new Float32Array(16000), options);
  return {
    modelVersion: asr.modelVersion,
    vad,
    transcribe: async (samples) => (await asr.transcribe(samples, options)).text,
    release: () => asr.release(),
  };
}

export const createEngine = (store: ModelStore, audio: AudioSource): SpeechEngine =>
  new PressEngine(audio, (hints) => loadModels((f) => store.read(f), hints));
