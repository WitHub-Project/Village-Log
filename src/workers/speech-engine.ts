import * as ort from 'onnxruntime-web/wasm';
import {
  createSpeechEngine,
  speechModels,
  type AudioSource,
  type SpeechEngine,
} from '@withub-project/witcore/speech';
import { ModelStore } from './model-store';

/**
 * 本物の音声認識（REAL-11。ADR 0018）。推論の実行環境が大きいので、speech Worker が使うときだけ読み込む。
 * スレッド数は1（マルチスレッドにするかは実機の計測 TV-06 の後に DEC-14 で決める）。
 */
ort.env.wasm.numThreads = 1;
ort.env.logLevel = 'error';

export const speechStore = (): ModelStore => new ModelStore(self.location.origin, speechModels);

export const createEngine = (store: ModelStore, audio: AudioSource): SpeechEngine =>
  createSpeechEngine({ ort, loadModel: (f) => store.read(f), audio });
