import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { FakeEmbedder } from '@domain/ports/fakes';
import { ContentLoadError, latestContent } from '@storage/content';
import { getSetting, openDb, type VillageLogDb } from '@storage/schema';
import {
  bootContent,
  checkContentUpdate,
  CONTENT_VERSIONS_KEY,
  preloadEmbedder,
  validateContent,
  type ModelStatus,
} from './boot';

const FILES: Record<string, string> = {};
const opened: VillageLogDb[] = [];

beforeAll(async () => {
  const manifest = await (await fetch('/content/manifest.json')).text();
  FILES['manifest.json'] = manifest;
  for (const f of (JSON.parse(manifest) as { files: { path: string }[] }).files)
    FILES[f.path] = await (await fetch(`/content/${f.path}`)).text();
});

async function db() {
  const d = await openDb(`app-content-${crypto.randomUUID()}`);
  opened.push(d);
  return d;
}
afterEach(async () => {
  for (const d of opened.splice(0)) {
    d.close();
    await d.delete();
  }
});

const serve =
  (files: Record<string, string>) =>
  (path: string): Promise<string> =>
    files[path] === undefined ? Promise.reject(new Error(`オフライン: ${path}`)) : Promise.resolve(files[path]);
const offline = () => Promise.reject(new Error('オフライン'));

describe('app/content: 配信データの起動時の読み込み（APP-01）', () => {
  it('読み込んで検査し、使っている版を settings に記録する', async () => {
    const d = await db();
    const boot = await bootContent({ db: d, fetchText: serve(FILES) });
    expect(boot.fromCache).toBe(false);
    expect(boot.records.length).toBe(Object.keys(FILES).length - 1);
    expect(boot.versions.advices).toBe('1.0.0');
    expect(boot.versions.cpuLines).toBe('2.0.0');
    expect(await getSetting(d, CONTENT_VERSIONS_KEY, {})).toEqual(boot.versions);
  });

  it('オフラインでは保存済みの版で動き、何もなければ例外', async () => {
    const d = await db();
    await bootContent({ db: d, fetchText: serve(FILES) });
    const again = await bootContent({ db: d, fetchText: offline });
    expect(again.fromCache).toBe(true);
    expect(again.error).toContain('オフライン');
    expect(again.versions.advices).toBe('1.0.0');
    await expect(bootContent({ db: await db(), fetchText: offline })).rejects.toBeInstanceOf(ContentLoadError);
  });

  it('改ざんされたファイルは入れず、前の版のまま', async () => {
    const d = await db();
    await bootContent({ db: d, fetchText: serve(FILES) });
    const manifest = JSON.parse(FILES['manifest.json']!) as { files: { kind: string; contentVersion: string }[] };
    manifest.files.find((f) => f.kind === 'rules')!.contentVersion = '1.1.0';
    const bad = await bootContent({
      db: d,
      fetchText: serve({ ...FILES, 'manifest.json': JSON.stringify(manifest), 'rules.v1.json': '{"x":1}' }),
    });
    expect(bad.fromCache).toBe(true);
    expect((await latestContent(d, 'rules'))?.version).toBe('1.0.0');
  });

  it('更新の確認: 配信元の版が記録と違うものを返す（取れなければ空）', async () => {
    const d = await db();
    await bootContent({ db: d, fetchText: serve(FILES) });
    expect(await checkContentUpdate(d, serve(FILES))).toEqual([]);
    const manifest = JSON.parse(FILES['manifest.json']!) as { files: { kind: string; contentVersion: string }[] };
    manifest.files.find((f) => f.kind === 'advices')!.contentVersion = '1.1.0';
    expect(await checkContentUpdate(d, serve({ 'manifest.json': JSON.stringify(manifest) }))).toEqual([
      { kind: 'advices', from: '1.0.0', to: '1.1.0' },
    ]);
    expect(await checkContentUpdate(d, offline)).toEqual([]);
    expect(await checkContentUpdate(d, serve({ 'manifest.json': '{"schemaVersion":9}' }))).toEqual([]);
  });

  it('検査の関数は manifest と各ファイルのスキーマを見る', () => {
    expect(validateContent('manifest', JSON.parse(FILES['manifest.json']!))).toEqual({ ok: true });
    expect(validateContent('manifest', { files: [] }).ok).toBe(false);
    expect(validateContent('rules', { x: 1 }).ok).toBe(false);
  });
});

describe('app/content: 埋め込みモデルの事前読み込み（APP-01）', () => {
  class CountingEmbedder extends FakeEmbedder {
    calls = 0;
    override embed(texts: readonly string[]) {
      this.calls++;
      return super.embed(texts);
    }
  }

  it('読み込み中は規則ベース、終われば埋め込み。想定場面は保存して使い回す', async () => {
    const d = await db();
    const boot = await bootContent({ db: d, fetchText: serve(FILES) });
    const advices = boot.records.find((r) => r.kind === 'advices')!;
    const seen: ModelStatus[] = [];
    const embedder = new CountingEmbedder();
    const pre = preloadEmbedder({ db: d, embedder, tier: 'light', advices, onStatus: (s) => seen.push(s) });
    expect(pre.classifier()).toBe('rules');
    expect(pre.status()).toEqual({ state: 'loading', progress: 0 });
    expect(await pre.ready).toBe(true);
    expect(pre.classifier()).toBe('embedding');
    expect(seen.map((s) => [s.state, s.progress])).toEqual([
      ['loading', 0],
      ['loading', 0.5],
      ['ready', 1],
    ]);
    expect(pre.scenes().size).toBe(67);
    expect(pre.scenes().get('C01')!.length).toBeGreaterThan(0);
    expect(embedder.calls).toBe(1);
    // 2回目は保存した埋め込みを使う
    const fresh = (await latestContent(d, 'advices'))!;
    const second = preloadEmbedder({ db: d, embedder, tier: 'light', advices: fresh });
    await second.ready;
    expect(embedder.calls).toBe(1);
    expect(second.scenes().size).toBe(67);
  });

  it('読み込みに失敗したら規則ベースのまま', async () => {
    const d = await db();
    const broken = new FakeEmbedder();
    broken.init = () => Promise.reject(new Error('メモリ不足'));
    const pre = preloadEmbedder({ db: d, embedder: broken, tier: 'standard' });
    expect(await pre.ready).toBe(false);
    expect(pre.status()).toMatchObject({ state: 'failed', error: 'メモリ不足' });
    expect(pre.classifier()).toBe('rules');
  });
});
