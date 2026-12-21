/**
 * 再現性テストの正解ファイルを作り直す（GM-04）。エンジン・配信データ・witcore の版を上げたときに使い、差分を確かめてからコミットする。
 *
 *   pnpm replay:update
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { record, REPLAY_DIR, SCENARIOS } from '../tests/replay/harness';

for (const s of SCENARIOS) {
  const file = record(s.name, s.setup);
  writeFileSync(resolve(REPLAY_DIR, s.file), JSON.stringify(file, null, 2) + '\n');
  console.info(
    `${s.file}: ${file.expected.days}日・${file.expected.facts.length}件の事実・${file.expected.lines.length}件のセリフ・${file.expected.winner}`,
  );
}
