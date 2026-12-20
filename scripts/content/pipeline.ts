import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as v from 'valibot';
import { ManifestSchema, parseContent } from '../../src/app/content/schema';
import { CONTENT_SCHEMA_VERSION, type ContentKind, type ContentOf, type Manifest, type ManifestFile } from '../../src/domain/content';

/**
 * 配信データの変換の仕組み（CNT-02）。変換器（converters.ts）が作った中身を検査し、
 * content/*.json と content/manifest.json に書く。check は作り直して差分がないことを確かめる。
 */
export interface ReviewStatus {
  readonly total: number;
  /** 監修者か承認日が空の行。 */
  readonly unreviewed: number;
}

export interface ConverterOutput<K extends ContentKind> {
  readonly content: ContentOf<K>;
  readonly review?: ReviewStatus;
  /** 変換の要約（件数など。表示用）。 */
  readonly summary?: Readonly<Record<string, number>>;
}

export interface Converter<K extends ContentKind = ContentKind> {
  readonly kind: K;
  /** content/ の中のファイル名（advices.v1.json）。 */
  readonly file: string;
  build(root: string): Promise<ConverterOutput<K>>;
}

export interface BuiltFile {
  readonly converter: Converter;
  readonly output: ConverterOutput<ContentKind>;
  readonly text: string;
  readonly entry: ManifestFile;
}

export const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

/** JSON の書き方（キーは変換器の順のまま、2字下げ、末尾に改行）。 */
export const toJson = (value: unknown): string => JSON.stringify(value, null, 2) + '\n';

/** 変換器をすべて走らせ、検査した中身と目録を作る。 */
export async function buildAll(root: string, converters: readonly Converter[]): Promise<{ files: BuiltFile[]; manifest: string }> {
  const files: BuiltFile[] = [];
  const seen = new Set<string>();
  for (const converter of converters) {
    if (seen.has(converter.file)) throw new Error(`同じファイル名の変換器が2つある: ${converter.file}`);
    seen.add(converter.file);
    const output = await converter.build(root);
    const checked = parseContent(converter.kind, output.content);
    if (!checked.ok)
      throw new Error(
        `${converter.file} がスキーマに合わない:\n${checked.issues.map((i) => `  ${i.path}: ${i.message}`).join('\n')}`,
      );
    const text = toJson(output.content);
    files.push({
      converter,
      output,
      text,
      entry: {
        kind: converter.kind,
        contentVersion: output.content.contentVersion,
        path: converter.file,
        sha256: sha256(text),
        bytes: Buffer.byteLength(text, 'utf8'),
        draft: output.content.draft,
      },
    });
  }
  const manifest: Manifest = { schemaVersion: CONTENT_SCHEMA_VERSION, files: files.map((f) => f.entry) };
  v.parse(ManifestSchema, manifest);
  return { files, manifest: toJson(manifest) };
}

export function writeAll(outDir: string, built: { files: BuiltFile[]; manifest: string }): void {
  mkdirSync(outDir, { recursive: true });
  for (const f of built.files) writeFileSync(join(outDir, f.converter.file), f.text);
  writeFileSync(join(outDir, 'manifest.json'), built.manifest);
}

/** 書いてあるものと作り直したものの違い（なければ空）。 */
export function diffAll(outDir: string, built: { files: BuiltFile[]; manifest: string }): string[] {
  const problems: string[] = [];
  const read = (name: string) => (existsSync(join(outDir, name)) ? readFileSync(join(outDir, name), 'utf8') : undefined);
  for (const f of built.files) {
    const onDisk = read(f.converter.file);
    if (onDisk === undefined) problems.push(`${f.converter.file} がない（pnpm content:build で作る）`);
    else if (onDisk !== f.text) problems.push(`${f.converter.file} が元の xlsx と違う（手で直していないか。pnpm content:build で作り直す）`);
  }
  const manifest = read('manifest.json');
  if (manifest === undefined) problems.push('manifest.json がない');
  else {
    if (manifest !== built.manifest) problems.push('manifest.json が作り直したものと違う');
    const parsed = v.safeParse(ManifestSchema, JSON.parse(manifest));
    if (!parsed.success) problems.push('manifest.json がスキーマに合わない');
    else
      for (const e of parsed.output.files) {
        const body = read(e.path);
        if (body === undefined) problems.push(`目録の ${e.path} がない`);
        else if (sha256(body) !== e.sha256) problems.push(`${e.path} のハッシュが目録と違う`);
      }
  }
  return problems;
}

/** リリースで止めるもの（draft のファイルと未監修の行）。 */
export function releaseBlockers(files: readonly BuiltFile[]): string[] {
  const out: string[] = [];
  for (const f of files) {
    if (f.entry.draft) out.push(`${f.entry.path} が draft`);
    if (f.output.review && f.output.review.unreviewed > 0)
      out.push(`${f.entry.path} に未監修の行が ${f.output.review.unreviewed} 件`);
  }
  return out;
}
