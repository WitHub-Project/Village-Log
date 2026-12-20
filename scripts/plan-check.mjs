// docs/PLAN.md の検査（BASE-10）。
// - タスク ID の重複、依存・完了条件の行の有無、存在しない依存、依存の循環
// - 本文中のタスク ID の参照がすべて存在すること、GAP・DEC の定義漏れ
// - 追跡表 10.1 に F-01〜F-23 がそろっていること
// `--next` を付けると、着手できるタスク（依存がすべて完了した未完了のタスク）を §0.1 の順で出す。
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--')) ?? 'docs/PLAN.md';
const md = readFileSync(file, 'utf8');
const lines = md.split(/\r?\n/);
const ID = '[A-Z]+-\\d+[a-z]?';
const taskRe = new RegExp(`^- \\[( |x)\\] \\*\\*(${ID})\\*\\* (.*)$`);

/** @type {Map<string, {id: string, title: string, deps: string[] | null, hasDone: boolean, checked: boolean, ms: string | null, line: number, star: boolean, human: boolean, external: boolean}>} */
const tasks = new Map();
const errors = [];
const warnings = [];
let cur = null;
let ms = null;
for (const [i, l] of lines.entries()) {
  const h = /^### (M\d|継続運用)/.exec(l);
  if (h) ms = h[1];
  const m = taskRe.exec(l);
  if (m) {
    if (tasks.has(m[2])) errors.push(`ID の重複: ${m[2]}`);
    cur = {
      id: m[2],
      title: m[3],
      deps: null,
      hasDone: false,
      checked: m[1] === 'x',
      ms,
      line: i + 1,
      star: m[3].includes('★'),
      human: m[3].includes('👤'),
      external: m[3].includes('🔗'),
    };
    tasks.set(m[2], cur);
    continue;
  }
  if (cur && /^ {2}- 依存: /.test(l)) {
    const d = l.replace(/^ {2}- 依存: /, '').trim();
    cur.deps = d === 'なし' ? [] : d.split(/[,、]\s*/).map((s) => s.trim());
  }
  if (cur && /^ {2}- 完了条件: /.test(l)) cur.hasDone = true;
}

for (const t of tasks.values()) {
  if (t.deps === null) errors.push(`${t.id}: 「依存」の行がない`);
  if (!t.hasDone) errors.push(`${t.id}: 「完了条件」の行がない`);
  for (const d of t.deps ?? []) if (!tasks.has(d)) errors.push(`${t.id}: 存在しない依存 ${d}`);
}

const state = new Map();
const stack = [];
const visit = (id) => {
  if (state.get(id) === 2) return;
  if (state.get(id) === 1) {
    errors.push(`依存の循環: ${[...stack, id].join(' -> ')}`);
    return;
  }
  state.set(id, 1);
  stack.push(id);
  for (const d of tasks.get(id)?.deps ?? []) visit(d);
  stack.pop();
  state.set(id, 2);
};
for (const id of tasks.keys()) visit(id);

const order = { M0: 0, M1: 1, M2: 2, M3: 3, M4: 4, 継続運用: 2.5 };
for (const t of tasks.values())
  for (const d of t.deps ?? []) {
    const dm = tasks.get(d)?.ms;
    if (dm && t.ms && order[dm] > order[t.ms] && t.ms !== '継続運用' && dm !== '継続運用')
      warnings.push(`${t.id}(${t.ms}) が後のマイルストーンの ${d}(${dm}) に依存している`);
  }

const nonTaskRef = /^(GAP|DEC|F|L|C|V|K|W|X|A|SHA|ADR)-\d+[a-z]?$/;
const refRe = new RegExp(`(${ID})(?:〜(${ID}))?`, 'g');
for (const [i, l] of lines.entries())
  for (const m of l.matchAll(refRe))
    for (const id of [m[1], m[2]].filter(Boolean)) {
      if (nonTaskRef.test(id) || id === 'INF-02a') continue;
      if (!tasks.has(id)) errors.push(`${i + 1} 行目: 存在しないタスク ${id} への参照`);
    }

for (const kind of ['GAP', 'DEC']) {
  const defined = new Set([...md.matchAll(new RegExp(`^\\| (${kind}-\\d+) \\|`, 'gm'))].map((m) => m[1]));
  for (const used of new Set([...md.matchAll(new RegExp(`${kind}-\\d+`, 'g'))].map((m) => m[0])))
    if (!defined.has(used)) errors.push(`${used} が定義されていない`);
}

const sec101 = md.split('### 10.1')[1]?.split('### 10.2')[0] ?? '';
for (let n = 1; n <= 23; n++) {
  const f = `F-${String(n).padStart(2, '0')}`;
  if (!new RegExp(`\\| ${f} \\|`).test(sec101)) errors.push(`追跡表 10.1 に ${f} がない`);
}

const all = [...tasks.values()];
const done = all.filter((t) => t.checked).length;
console.info(`タスク ${all.length} 件（完了 ${done}・残り ${all.length - done}）`);
if (warnings.length) console.info(`注意:\n  ${warnings.join('\n  ')}`);

if (args.includes('--next')) {
  const ready = all.filter(
    (t) => !t.checked && (t.deps ?? []).every((d) => tasks.get(d)?.checked) && !t.human && !t.external,
  );
  const rank = (t) => [order[t.ms ?? 'M4'] ?? 9, t.star ? 0 : 1, t.line];
  ready.sort((a, b) => {
    const [x, y] = [rank(a), rank(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  });
  console.info('着手できるタスク:');
  for (const t of ready) console.info(`  ${t.id} ${t.title}`);
  const waiting = all.filter(
    (t) => !t.checked && (t.human || t.external) && (t.deps ?? []).every((d) => tasks.get(d)?.checked),
  );
  if (waiting.length) {
    console.info('人・外部の作業を待つタスク（依存はそろっている）:');
    for (const t of waiting) console.info(`  ${t.id} ${t.title}`);
  }
}

if (errors.length) {
  console.error(`誤り:\n  ${errors.join('\n  ')}`);
  process.exit(1);
}
console.info('誤りなし');
