/**
 * 発言分類の初期データを作り、件数と分類ごとの分布を出す（CNT-10）。
 *
 *   pnpm eval:dataset          作り直して書く
 *   pnpm eval:dataset --check  書いてあるものが最新か確かめる
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { buildDataset, DATASET_PATH, distribution, toJsonl } from './dataset';

const root = resolve(import.meta.dirname, '../..');
const rows = await buildDataset(root);
const text = toJsonl(rows);
const out = resolve(root, DATASET_PATH);
const count = (f: (r: (typeof rows)[number]) => boolean) => rows.filter(f).length;
console.info(
  `全 ${rows.length} 件（学習 ${count((r) => r.split === 'train')}・確認 ${count((r) => r.split === 'heldout')}・ラベルなし ${count((r) => r.split === 'unlabeled')}）`,
);
console.table(
  Object.entries(distribution(rows))
    .sort((a, b) => b[1].train + b[1].heldout - (a[1].train + a[1].heldout))
    .map(([label, n]) => ({ 分類: label, 学習: n.train, 確認: n.heldout })),
);
if (process.argv.includes('--check')) {
  if (!existsSync(out) || readFileSync(out, 'utf8') !== text) {
    console.error(`${DATASET_PATH} が最新でない。pnpm eval:dataset で作り直す`);
    process.exit(1);
  }
  console.info(`${DATASET_PATH} は最新`);
} else {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, text);
  console.info(`${DATASET_PATH} を書いた`);
}
