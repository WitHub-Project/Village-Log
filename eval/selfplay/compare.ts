/**
 * 自動対戦の結果を前回と比べ、Markdown の表を出す（OPS-02・CPU-17）。
 *
 *   tsx eval/selfplay/compare.ts <前回のフォルダ> <今回のフォルダ>
 *
 * 前回との差に付く ＊ は、対戦数から見て偶然とは言いにくい差（95%）。付かない差は「変わったとは言えない」。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DIFFICULTIES, type Difficulty } from '../../src/domain/content';
import { addCounts, METRICS, STYLE_METRICS, valueOf, type Counts, type MetricDef } from './metrics';
import type { ComboSummary } from './selfplay';

export interface Report {
  readonly startedAt?: string;
  readonly config?: Readonly<Record<string, unknown>>;
  readonly seconds?: number;
  readonly summaries: readonly ComboSummary[];
}

export function readReports(dir: string): ComboSummary[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) => (JSON.parse(readFileSync(join(dir, f), 'utf8')) as Report).summaries);
}

const LABEL: Readonly<Record<Difficulty, string>> = { easy: '初級', normal: '中級', hard: '上級' };
const key = (s: ComboSummary) => `${s.preset}/${s.difficulty}/${s.wolves ?? ''}`;
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const signed = (x: number) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}`;

/** 2つの割合の差が、偶然とは言いにくいか（95%）。 */
export function isClear(p1: number, n1: number, p2: number, n2: number): boolean {
  if (n1 <= 0 || n2 <= 0) return false;
  const p = (p1 * n1 + p2 * n2) / (n1 + n2);
  const se = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
  return Math.abs(p1 - p2) > 1.96 * se;
}

const size = (s: string) => Number(/\d+/.exec(s)?.[0] ?? 0);
const byCombo = (a: ComboSummary, b: ComboSummary) =>
  size(a.preset) - size(b.preset) ||
  DIFFICULTIES.indexOf(a.difficulty) - DIFFICULTIES.indexOf(b.difficulty) ||
  DIFFICULTIES.indexOf(a.wolves ?? 'easy') - DIFFICULTIES.indexOf(b.wolves ?? 'easy');

function rateDiff(cur: number, n: number, prev: number | undefined, m: number): string {
  if (prev === undefined) return '—';
  return `${signed(cur - prev)}${isClear(cur, n, prev, m) ? '＊' : ''}`;
}

function winTable(previous: readonly ComboSummary[], current: readonly ComboSummary[]): string[] {
  const before = new Map(previous.map((s) => [key(s), s]));
  return [
    '| 構成 | 難易度 | 対戦 | 村勝率 | 前回との差 | 破綻 | 上位に人狼 | 前回との差 | 平均日数 | 1戦ms |',
    '|---|---|---|---|---|---|---|---|---|---|',
    ...[...current].sort(byCombo).map((s) => {
      const p = before.get(key(s));
      const broken = s.breakdowns.stall + s.breakdowns.exception + s.breakdowns.lineFailure;
      return `| ${s.preset} | ${LABEL[s.difficulty]} | ${s.games} | ${pct(s.villageWinRate)} | ${rateDiff(s.villageWinRate, s.games, p?.villageWinRate, p?.games ?? 0)} | ${broken} | ${pct(s.wolvesInTopRate)} | ${p ? signed(s.wolvesInTopRate - p.wolvesInTopRate) : '—'} | ${s.averageDays.toFixed(2)} | ${s.averageMs.toFixed(1)} |`;
    }),
  ];
}

/** 難易度ごとに、全部の構成を足した指標。 */
function metricTable(previous: readonly ComboSummary[], current: readonly ComboSummary[]): string[] {
  const names = new Set(current.map(key));
  const sum = (list: readonly ComboSummary[], d: Difficulty): Counts =>
    list
      .filter((s) => s.difficulty === d && names.has(key(s)))
      .reduce<Counts>((c, s) => addCounts(c, s.counts ?? {}), {});
  const shown = DIFFICULTIES.filter((d) => current.some((s) => s.difficulty === d));
  const now = new Map(shown.map((d) => [d, sum(current, d)]));
  const old = new Map(shown.map((d) => [d, sum(previous, d)]));
  const cell = (m: MetricDef, d: Difficulty) => {
    const c = now.get(d)!;
    const p = old.get(d)!;
    const a = valueOf(m, c);
    const b = valueOf(m, p);
    if (a === undefined) return '—';
    if (m.unit === 'per') return `${a.toFixed(2)}${b === undefined ? '' : `（${b.toFixed(2)}）`}`;
    const diff = b === undefined ? '' : `（${rateDiff(a, c[m.den] ?? 0, b, p[m.den] ?? 0)}）`;
    return `${pct(a)}${diff}`;
  };
  const arrow = { lower: '少ないほど良い', higher: '多いほど良い', info: '見るだけ' } as const;
  return [
    `| 種類 | 指標 | 向き | ${shown.map((d) => LABEL[d]).join(' | ')} |`,
    `|---|---|---|${shown.map(() => '---').join('|')}|`,
    ...METRICS.map(
      (m) => `| ${m.group} | ${m.label} | ${arrow[m.better]} | ${shown.map((d) => cell(m, d)).join(' | ')} |`,
    ),
  ];
}

/**
 * 推理の特徴が、人狼に付く割合とそれ以外に付く割合の比（1 より大きいほど人狼の手がかりになる）。
 * 初級は特徴を使わず、人狼がわざと手がかりを残すので、中級と上級だけで見る。
 */
function featureTable(current: readonly ComboSummary[]): string[] {
  const all = current
    .filter((s) => s.difficulty !== 'easy')
    .reduce<Counts>((c, s) => addCounts(c, s.counts ?? {}), {});
  const names = Object.keys(all)
    .filter((k) => k.startsWith('feature:other:') || k.startsWith('feature:wolf:'))
    .map((k) => k.split(':')[2]!);
  const wolf = all['feature:wolf'] ?? 0;
  const other = all['feature:other'] ?? 0;
  if (!wolf || !other) return [];
  return [
    '',
    '| 推理の特徴（中級と上級） | 人狼に付いた割合 | それ以外 | 比 |',
    '|---|---|---|---|',
    ...[...new Set(names)].sort().map((f) => {
      const a = (all[`feature:wolf:${f}`] ?? 0) / wolf;
      const b = (all[`feature:other:${f}`] ?? 0) / other;
      return `| ${f} | ${pct(a)} | ${pct(b)} | ${b > 0 ? (a / b).toFixed(2) : '—'} |`;
    }),
  ];
}

const STYLE_LABEL: Readonly<Record<string, string>> = {
  calm: '穏やか',
  bold: '強気',
  careful: '慎重',
  chatty: 'おしゃべり',
};

/** 性格ごとの話し方（全部の構成と難易度の合計。かっこの中は前回）。 */
function styleTable(previous: readonly ComboSummary[], current: readonly ComboSummary[]): string[] {
  const names = new Set(current.map(key));
  const sum = (list: readonly ComboSummary[]) =>
    list.filter((s) => names.has(key(s))).reduce<Counts>((c, s) => addCounts(c, s.counts ?? {}), {});
  const [now, old] = [sum(current), sum(previous)];
  const styles = [
    ...new Set(
      Object.keys(now)
        .filter((k) => k.startsWith('style:'))
        .map((k) => k.split(':')[1]!),
    ),
  ];
  if (styles.length === 0) return [];
  const order = Object.keys(STYLE_LABEL);
  const rank = (s: string) => order.indexOf(s.split('/')[0]!);
  styles.sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
  const cell = (c: Counts, s: string, num: string, den: string) => {
    const n = c[`style:${s}:${den}`] ?? 0;
    return n > 0 ? pct((c[`style:${s}:${num}`] ?? 0) / n) : undefined;
  };
  const head = styles.map((s) => {
    const [p, sub] = s.split('/');
    return `${STYLE_LABEL[p!] ?? p}${sub ? ` ${sub}` : ''}`;
  });
  return [
    '',
    `| 性格ごとの話し方 | ${head.join(' | ')} |`,
    `|---|${styles.map(() => '---').join('|')}|`,
    ...STYLE_METRICS.map(({ label, num, den }) => {
      const cells = styles.map((s) => {
        const before = cell(old, s, num, den);
        return `${cell(now, s, num, den) ?? '—'}${before ? `（${before}）` : ''}`;
      });
      return `| ${label} | ${cells.join(' | ')} |`;
    }),
  ];
}

/** 食い違う発言とかみ合わない答えの、多い順の内訳。 */
function reasonTable(current: readonly ComboSummary[]): string[] {
  const all = current.reduce<Counts>((c, s) => addCounts(c, s.counts ?? {}), {});
  const rows = Object.entries(all)
    .filter(([k]) => k.startsWith('false:') || k.startsWith('off:'))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12);
  if (rows.length === 0) return [];
  return [
    '',
    '| 不自然な発言の内訳 | 件数 |',
    '|---|---|',
    ...rows.map(([k, n]) => `| ${k.replace('false:', '').replace('off:', '答え: ')} | ${n} |`),
  ];
}

/** 村と人狼の難易度を変えた対戦の、村の勝率の表（行が村、列が人狼陣営）。 */
function versusTable(current: readonly ComboSummary[]): string[] {
  const presets = [...new Set([...current].sort(byCombo).map((s) => s.preset))];
  return presets.flatMap((preset) => [
    '',
    `### ${preset}（村の勝率）`,
    '',
    `| 村＼人狼 | ${DIFFICULTIES.map((d) => LABEL[d]).join(' | ')} |`,
    `|---|${DIFFICULTIES.map(() => '---').join('|')}|`,
    ...DIFFICULTIES.map(
      (v) =>
        `| ${LABEL[v]} | ${DIFFICULTIES.map((w) => {
          const s = current.find((x) => x.preset === preset && x.difficulty === v && x.wolves === w);
          return s ? pct(s.villageWinRate) : '—';
        }).join(' | ')} |`,
    ),
  ]);
}

export function compareTable(previous: readonly ComboSummary[], current: readonly ComboSummary[]): string {
  if (current.some((s) => s.wolves)) return ['## 難易度の強さの比べ', ...versusTable(current)].join('\n');
  return [
    '## 毎夜の自動対戦',
    '',
    ...winTable(previous, current),
    '',
    ...metricTable(previous, current),
    ...reasonTable(current),
    ...featureTable(current),
    ...styleTable(previous, current),
    '',
    previous.length ? '' : '前回の結果はない（初回）。',
  ].join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const [prev = 'previous', cur = 'current'] = process.argv.slice(2);
  console.info(compareTable(readReports(prev), readReports(cur)));
}
