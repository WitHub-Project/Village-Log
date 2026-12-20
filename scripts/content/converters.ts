import { cpuLinesConverter } from './cpu-lines';
import { personalitiesConverter } from './personalities';
import type { Converter } from './pipeline';

/** 変換器の一覧（CNT-03〜09 で足す）。 */
export const CONVERTERS: readonly Converter[] = [cpuLinesConverter, personalitiesConverter];
