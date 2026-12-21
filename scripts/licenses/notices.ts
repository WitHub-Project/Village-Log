/**
 * 第三者ライセンスの表記を作る（REL-04）。本番で配る依存（--prod）の名前・版・ライセンスと本文を
 * public/THIRD_PARTY_NOTICES.txt に書く。設定の画面から開ける。
 * モデルのライセンスは witcore が持つ（EXT-01 でつないだら、その表記をここに足す）。
 *
 *   pnpm licenses:notices
 */
import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

interface Entry {
  readonly name: string;
  readonly versions: readonly string[];
  readonly paths: readonly string[];
  readonly license: string;
  readonly homepage?: string;
}

const root = resolve(import.meta.dirname, '../..');
const json = execSync('pnpm licenses list --prod --json', { cwd: root, encoding: 'utf8' });
const byLicense = JSON.parse(json) as Record<string, Entry[]>;
const entries = Object.values(byLicense)
  .flat()
  // 自分たちの共通ライブラリは第三者ではない（その依存は載せる）
  .filter((e) => !e.name.startsWith('@withub-project/'))
  .sort((a, b) => a.name.localeCompare(b.name));

function licenseText(dir: string): string | undefined {
  if (!existsSync(dir)) return undefined;
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(f));
  return file ? readFileSync(join(dir, file), 'utf8').trim() : undefined;
}

const blocks = entries.map((e) => {
  const text = e.paths.map(licenseText).find((t) => t !== undefined);
  return [
    `${e.name} ${e.versions.join(', ')}`,
    `License: ${e.license}`,
    ...(e.homepage ? [`Homepage: ${e.homepage}`] : []),
    '',
    text ?? '(ライセンスの本文がパッケージに含まれていない)',
  ].join('\n');
});

const header = [
  'Village Log — THIRD PARTY NOTICES',
  '',
  'このアプリが使っている第三者のソフトウェアと、そのライセンスです。',
  '音声認識・埋め込みのモデルのライセンスは、共通ライブラリ witcore の表記に従います（つないだ版で追記します）。',
  '肖像・ロゴは Village Log のものです。',
  '',
  `パッケージ: ${entries.length} 件`,
].join('\n');

const out = [header, ...blocks].join(`\n\n${'-'.repeat(72)}\n\n`) + '\n';
writeFileSync(resolve(root, 'public/THIRD_PARTY_NOTICES.txt'), out);
console.info(`public/THIRD_PARTY_NOTICES.txt（${entries.length} 件）`);
