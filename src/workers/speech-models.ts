import { chibiAsrV2Models } from '@withub-project/witcore/chibi/asr-v2';
import { speechModels, type ModelFile } from '@withub-project/witcore/speech';

/** 発話区間の検出（Silero VAD）。文字起こしは無音でも何か書くことがあるので、話し声のある区間だけを渡す。 */
export const vadModel: ModelFile = speechModels.find((f) => f.id === 'vad')!;
/** 音声入力で使うモデル（約31MB。ADR 0042）。 */
export const speechFiles: readonly ModelFile[] = [vadModel, ...chibiAsrV2Models];
