import { advicesConverter } from './advices';
import { charactersConverter } from './characters';
import { cpuLinesConverter } from './cpu-lines';
import { personalitiesConverter } from './personalities';
import { dictionariesConverter } from './dictionaries';
import type { Converter } from './pipeline';
import { regulationsConverter } from './regulations';
import { rulesConverter } from './rules';

/** 変換器の一覧（CNT-03〜09 で足す）。 */
export const CONVERTERS: readonly Converter[] = [advicesConverter, cpuLinesConverter, personalitiesConverter, regulationsConverter, rulesConverter, dictionariesConverter, charactersConverter];
