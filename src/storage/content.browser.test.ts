import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as v from 'valibot';
import { ManifestSchema, parseContent } from '@app/content/schema';
import type { ContentKind } from '@domain/content';
import {
  cachedEmbeddings,
  ContentLoadError,
  contentAt,
  latestContent,
  loadContent,
  sha256Hex,
  type ContentLoader,
} from './content';
import { openDb, type VillageLogDb } from './schema';

const PATHS = [
  'manifest.json',
  'advices.v1.json',
  'characters.v1.json',
  'cpu-lines.v2.json',
  'dictionaries.v1.json',
  'personalities.v1.json',
  'regulations.v1.json',
  'rules.v1.json',
];
/** 開発サーバーが /content/ で配る配信データ（vite の contentPlugin）。 */
const FILES: Record<string, string> = {};
let manifestText = '';
let rules = '';
let personalities = '';
beforeAll(async () => {
  for (const p of PATHS) FILES[p] = await (await fetch(`/content/${p}`)).text();
  manifestText = FILES['manifest.json']!;
  rules = FILES['rules.v1.json']!;
  personalities = FILES['personalities.v1.json']!;
});

const opened: VillageLogDb[] = [];
async function freshDb() {
  const db = await openDb(`content-${crypto.randomUUID()}`);
  opened.push(db);
  return db;
}
afterEach(async () => {
  for (const db of opened.splice(0)) {
    db.close();
    await db.delete();
  }
});

function loader(files: Record<string, string>, extra: Partial<ContentLoader> = {}) {
  const fetched: string[] = [];
  const l: ContentLoader = {
    fetchText: (path) => {
      fetched.push(path);
      const t = files[path];
      return t === undefined ? Promise.reject(new Error(`ない: ${path}`)) : Promise.resolve(t);
    },
    validate: (kind, data) => {
      if (kind === 'manifest') {
        const r = v.safeParse(ManifestSchema, data);
        return r.success ? { ok: true } : { ok: false, message: r.issues[0].message };
      }
      const r = parseContent(kind, data);
      return r.ok
        ? { ok: true }
        : { ok: false, message: r.issues.map((i) => `${i.path}: ${i.message}`).join('; ') };
    },
    ...extra,
  };
  return { l, fetched };
}

/** 中身を差し替えた manifest とファイル一式（ハッシュと大きさは合わせる）。 */
async function withFile(path: string, text: string) {
  const manifest = JSON.parse(manifestText) as { files: { path: string; sha256: string; bytes: number }[] };
  for (const f of manifest.files)
    if (f.path === path) {
      f.sha256 = await sha256Hex(text);
      f.bytes = new TextEncoder().encode(text).byteLength;
    }
  return { ...FILES, [path]: text, 'manifest.json': JSON.stringify(manifest) };
}

describe('配信データの読み込み・検査（STO-06）', () => {
  it('manifest のファイルをすべて検査して入れる。同じ版がもうあれば読み直さない', async () => {
    const db = await freshDb();
    const { l, fetched } = loader(FILES, { manifestSha256: await sha256Hex(manifestText) });
    const records = await loadContent(db, l);
    expect(records.map((r) => r.kind).sort()).toEqual(
      ['advices', 'characters', 'cpuLines', 'dictionaries', 'personalities', 'regulations', 'rules'].sort(),
    );
    expect(await db.content.count()).toBe(7);
    const again = loader(FILES);
    await loadContent(db, again.l);
    expect(again.fetched).toEqual(['manifest.json']);
    expect(fetched.length).toBe(8);
  });

  it('ハッシュの不一致・大きさの不一致・manifest の改ざんを拒み、何も入れない', async () => {
    const db = await freshDb();
    const tampered = rules.replace('"draft": true', '"draft": false');
    await expect(loadContent(db, loader({ ...FILES, 'rules.v1.json': tampered }).l)).rejects.toThrow(
      ContentLoadError,
    );
    await expect(loadContent(db, loader({ ...FILES, 'rules.v1.json': rules + ' ' }).l)).rejects.toThrow(
      '大きさ',
    );
    await expect(loadContent(db, loader(FILES, { manifestSha256: '0'.repeat(64) }).l)).rejects.toThrow(
      'manifest.json のハッシュ',
    );
    expect(await db.content.count()).toBe(0);
  });

  it('スキーマ違反（ハッシュは合っていても）と JSON でないものを拒む', async () => {
    const db = await freshDb();
    const bad = JSON.parse(personalities) as { personalities: { speakProbability: number }[] };
    bad.personalities[0]!.speakProbability = 2;
    await expect(
      loadContent(db, loader(await withFile('personalities.v1.json', JSON.stringify(bad))).l),
    ).rejects.toThrow('スキーマに合わない');
    await expect(loadContent(db, loader(await withFile('rules.v1.json', '{oops')).l)).rejects.toThrow(
      'JSON でない',
    );
    await expect(
      loadContent(db, loader({ ...FILES, 'manifest.json': '{"schemaVersion":1}' }).l),
    ).rejects.toThrow('manifest.json がスキーマ');
    expect(await db.content.count()).toBe(0);
  });

  it('新しいゲームはいちばん新しい版、進行中のゲームは始めたときの版を使う', async () => {
    const db = await freshDb();
    const kind: ContentKind = 'rules';
    for (const version of ['1.0.0', '1.10.0', '1.2.0'])
      await db.content.put({ kind, version, sha256: version, data: { version } });
    expect((await latestContent(db, kind))?.version).toBe('1.10.0');
    expect((await contentAt(db, kind, '1.2.0'))?.data).toEqual({ version: '1.2.0' });
    expect(await latestContent(db, 'advices')).toBeUndefined();
  });

  it('埋め込みはモデルの版ごとにキャッシュし、版が変われば作り直す', async () => {
    const db = await freshDb();
    await db.content.put({ kind: 'advices', version: '1.0.0', sha256: 'x', data: {} });
    let calls = 0;
    const compute = (n: number) => () => {
      calls++;
      return Promise.resolve([new Float32Array([n, n])]);
    };
    expect(await cachedEmbeddings(db, 'advices', '1.0.0', 'm1', compute(1))).toEqual([
      new Float32Array([1, 1]),
    ]);
    expect(await cachedEmbeddings(db, 'advices', '1.0.0', 'm1', compute(9))).toEqual([
      new Float32Array([1, 1]),
    ]);
    expect(calls).toBe(1);
    expect(await cachedEmbeddings(db, 'advices', '1.0.0', 'm2', compute(2))).toEqual([
      new Float32Array([2, 2]),
    ]);
    expect(calls).toBe(2);
    await expect(cachedEmbeddings(db, 'rules', '9.9.9', 'm1', compute(3))).rejects.toThrow(
      '読み込まれていない',
    );
  });
});
