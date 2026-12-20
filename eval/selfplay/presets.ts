import regulations from '../../content/regulations.v1.json';
import type { RegulationsContent } from '../../src/domain/content';
import { totalPlayers, type Regulation } from '../../src/domain/types';

/** 自動対戦のプリセット（配信データ regulations.v1.json のソロのプリセットを人数で引く。CNT-07）。 */
export const SELFPLAY_PRESETS: Readonly<Record<number, Regulation>> = Object.fromEntries(
  (regulations as RegulationsContent).presets.filter((p) => p.solo).map((p) => [totalPlayers(p.roles), p]),
);
