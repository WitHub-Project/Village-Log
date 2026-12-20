import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { sampleContent } from '../../src/app/content/fixtures';
import { buildAll, diffAll, releaseBlockers, sha256, writeAll, type Converter } from './pipeline';

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'content-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const samples = sampleContent();
const dictionaries: Converter<'dictionaries'> = {
  kind: 'dictionaries',
  file: 'dictionaries.v1.json',
  build: () => Promise.resolve({ content: samples.dictionaries, summary: { 項目: 1 } }),
};
const regulations: Converter<'regulations'> = {
  kind: 'regulations',
  file: 'regulations.v1.json',
  build: () => Promise.resolve({ content: { ...samples.regulations, draft: false }, review: { total: 3, unreviewed: 0 } }),
};

describe('配信データの変換の仕組み', () => {
  it('変換器がなくても目録だけ作れて、check が通る', async () => {
    const out = tmp();
    const built = await buildAll(out, []);
    writeAll(out, built);
    expect(JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'))).toEqual({ schemaVersion: 1, files: [] });
    expect(diffAll(out, built)).toEqual([]);
  });
  it('目録に版・ハッシュ・大きさ・draft を書く', async () => {
    const out = tmp();
    const built = await buildAll(out, [dictionaries, regulations]);
    writeAll(out, built);
    const text = readFileSync(join(out, 'dictionaries.v1.json'), 'utf8');
    const manifest = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8')) as { files: unknown[] };
    expect(manifest.files[0]).toEqual({
      kind: 'dictionaries',
      contentVersion: '1.0.0',
      path: 'dictionaries.v1.json',
      sha256: sha256(text),
      bytes: Buffer.byteLength(text),
      draft: true,
    });
    expect(diffAll(out, built)).toEqual([]);
  });
  it('手で直したファイル・消えたファイル・ハッシュの違いを見つける', async () => {
    const out = tmp();
    const built = await buildAll(out, [dictionaries]);
    writeAll(out, built);
    writeFileSync(join(out, 'dictionaries.v1.json'), '{}\n');
    const problems = diffAll(out, built);
    expect(problems.some((p) => p.includes('元の xlsx と違う'))).toBe(true);
    expect(problems.some((p) => p.includes('ハッシュが目録と違う'))).toBe(true);
    rmSync(join(out, 'dictionaries.v1.json'));
    expect(diffAll(out, built).some((p) => p.includes('がない'))).toBe(true);
  });
  it('スキーマに合わない中身は、どこが違うかを示して止める', async () => {
    const bad: Converter<'dictionaries'> = {
      kind: 'dictionaries',
      file: 'dictionaries.v1.json',
      build: () => Promise.resolve({ content: { ...samples.dictionaries, entries: [{ kind: 'role', from: [], to: 'x' }] } }),
    };
    await expect(buildAll(tmp(), [bad])).rejects.toThrow('entries.0.from');
  });
  it('同じファイル名の変換器は止める', async () => {
    await expect(buildAll(tmp(), [dictionaries, dictionaries])).rejects.toThrow('同じファイル名');
  });
  it('リリースでは draft と未監修の行で止める', async () => {
    const built = await buildAll(tmp(), [dictionaries, regulations]);
    expect(releaseBlockers(built.files)).toEqual(['dictionaries.v1.json が draft']);
    const unreviewed: Converter<'regulations'> = { ...regulations, build: () => Promise.resolve({ content: { ...samples.regulations, draft: false }, review: { total: 3, unreviewed: 2 } }) };
    expect(releaseBlockers((await buildAll(tmp(), [unreviewed])).files)).toEqual(['regulations.v1.json に未監修の行が 2 件']);
  });
});
