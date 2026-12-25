/**
 * 音声認識のモデル（約162MB）と CPU の声のモデル（約10MB）を、版を固定した出どころから .cache/models に取る（ADR 0018）。
 * SHA-256 を確かめ、すでに正しいものがあれば取らない。
 *
 *   pnpm models:fetch
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { localPath, matches, models, readVerified } from './files.ts';

await Promise.all(
  models.map(async (f) => {
    if (await readVerified(f)) return console.info(`${f.id}: 取得済み`);
    const res = await fetch(f.url);
    if (!res.ok) throw new Error(`${f.id} を取得できない（${res.status}）`);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (!matches(f, bytes)) throw new Error(`${f.id} の中身が witcore の一覧と違う`);
    await mkdir(dirname(localPath(f)), { recursive: true });
    await writeFile(localPath(f), bytes);
    console.info(`${f.id}: ${(bytes.length / 1e6).toFixed(1)}MB`);
  }),
);
