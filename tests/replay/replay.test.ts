import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { currentVersions, replay, REPLAY_DIR, SCENARIOS, type ReplayFile } from './harness';

describe('再現性（GM-04）', () => {
  it.each(SCENARIOS.map((s) => [s.file] as const))('%s', (name) => {
    const file = JSON.parse(readFileSync(resolve(REPLAY_DIR, name), 'utf8')) as ReplayFile;
    expect(
      file.versions,
      '版が変わった。pnpm replay:update で正解ファイルを作り直し、差分を確かめる',
    ).toEqual(currentVersions());
    const got = replay(file);
    expect(got.facts).toEqual(file.expected.facts);
    expect(got.lines).toEqual(file.expected.lines);
    expect(got.inference).toEqual(file.expected.inference);
    expect(got.advice).toEqual(file.expected.advice);
    expect(got.winner).toBe(file.expected.winner);
    expect(got.days).toBe(file.expected.days);
  });
});
