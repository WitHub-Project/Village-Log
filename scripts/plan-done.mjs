// docs/PLAN.md のタスクに完了の印を付ける（BASE-10）。
// 使い方: pnpm plan:done BASE-10 [ID ...]   （日付は今日。--date YYYY-MM-DD で指定できる）
import { readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
let date = new Date().toLocaleDateString('sv-SE');
const ids = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--date') date = args[++i] ?? date;
  else ids.push(args[i]);
}
const file = 'docs/PLAN.md';
let md = readFileSync(file, 'utf8');
let failed = false;
for (const id of new Set(ids)) {
  const re = new RegExp(`^- \\[ \\] (\\*\\*${id}\\*\\*.*)$`, 'm');
  if (!re.test(md)) {
    console.error(`未完了のタスク ${id} が見つからない`);
    failed = true;
    continue;
  }
  md = md.replace(re, `- [x] $1（完了 ${date}）`);
  console.info(`${id} を完了にした（${date}）`);
}
writeFileSync(file, md);
process.exit(failed ? 1 : 0);
