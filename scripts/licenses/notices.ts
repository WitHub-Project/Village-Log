/**
 * 第三者ライセンスの表記を作る（REL-04）。本番で配る依存（--prod）の名前・版・ライセンスと本文を
 * public/THIRD_PARTY_NOTICES.txt に書く。設定の画面から開ける。
 * モデルは、witcore の一覧（speechModels・chibiTtsModels）の出どころとライセンスを載せる（REAL-11・UX-25）。
 *
 *   pnpm licenses:notices
 */
import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chibiTtsModels } from '@withub-project/witcore/chibi/tts';
import { speechModels } from '@withub-project/witcore/speech';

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

const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;
// Apache-2.0 の本文は typescript のパッケージのものを使う（同じ文書）
const APACHE = readFileSync(resolve(root, 'node_modules/typescript/LICENSE.txt'), 'utf8').trim();
const MODELS = [
  {
    name: 'ReazonSpeech k2 v2（音声認識のモデル）',
    license: 'Apache-2.0',
    text: APACHE,
    files: speechModels.filter((f) => f.license === 'Apache-2.0'),
  },
  {
    name: 'chibi-tts・chibi-yomi（CPU の声と読みのモデル。アプリで声の高さや響きを変えて使う）',
    license: 'Apache-2.0',
    text: APACHE,
    files: chibiTtsModels,
  },
  {
    name: 'Silero VAD v6.3（発話区間の検出のモデル）',
    license: 'MIT',
    text: `MIT License\n\nCopyright (c) 2020-present Silero Team\n\n${MIT}`,
    files: speechModels.filter((f) => f.license === 'MIT'),
  },
];
const covered = new Map(MODELS.flatMap((m) => m.files.map((f) => [f.id, m.license])));
for (const f of [...speechModels, ...chibiTtsModels])
  if (covered.get(f.id) !== f.license)
    throw new Error(`モデル ${f.id} のライセンス ${f.license} の表記がない`);
const modelBlocks = MODELS.map((m) =>
  [m.name, `License: ${m.license}`, ...m.files.map((f) => `Source: ${f.url}`), '', m.text].join('\n'),
);

const header = [
  'Village Log — THIRD PARTY NOTICES',
  '',
  'このアプリが使っている第三者のソフトウェアと、そのライセンスです。',
  '音声認識と CPU の声のモデルは、終わりにまとめて載せています。',
  '肖像・ロゴは Village Log のものです。',
  '',
  `パッケージ: ${entries.length} 件`,
].join('\n');

const out =
  [header, ...blocks, ...modelBlocks].join(`\n\n${'-'.repeat(72)}\n\n`).replace(/\r\n?/g, '\n') + '\n';
writeFileSync(resolve(root, 'public/THIRD_PARTY_NOTICES.txt'), out);
console.info(`public/THIRD_PARTY_NOTICES.txt（${entries.length} 件）`);
