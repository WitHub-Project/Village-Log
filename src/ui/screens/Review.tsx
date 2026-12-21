import { useEffect, useState } from 'preact/hooks';
import { useParams } from 'wouter-preact';
import { loadReview, loadSoloStats, type ReviewLoad, type SoloStatsView } from '@app/review/load';
import type { Review as ReviewData } from '@app/review/review';
import { ADVICE_TYPE_LABELS } from '@app/advice/advise';
import { roleLabel } from '@app/solo/setup';
import { Card, Tag } from '../components';
import { Page } from './Page';
import s from './screens.module.css';

const pct = (x: number | undefined) => (x === undefined ? '—' : `${Math.round(x * 100)}%`);
const DIFF = { easy: '初級', normal: '中級', hard: '上級' } as const;
/** 線の色（人ごと。暗い背景で見分けやすいもの）。 */
const LINE_COLORS = [
  '#7cc8ff',
  '#f2626b',
  '#4cc38a',
  '#f5a04a',
  '#c9a0ff',
  '#ffd166',
  '#5b9cf0',
  '#ff8fab',
  '#9ad1b5',
];

/** 振り返りと戦績（UI-09。仕様 6.7、F-13・F-21）。 */
export function Review() {
  const { id } = useParams<{ id: string }>();
  const [load, setLoad] = useState<ReviewLoad | undefined>();
  const [stats, setStats] = useState<SoloStatsView | undefined>();
  useEffect(() => {
    void loadReview(id).then(setLoad, () => setLoad({ kind: 'missing' }));
    void loadSoloStats().then(setStats);
  }, [id]);
  return (
    <Page title="振り返り">
      {load?.kind === 'missing' && <p role="alert">この対局は見つかりません。</p>}
      {load?.kind === 'playing' && (
        <p role="alert">この対局はまだ終わっていません。終わってから振り返れます。</p>
      )}
      {load?.kind === 'noRoles' && <p role="alert">全員の役職が分からないので、振り返りを作れません。</p>}
      {load?.kind === 'ready' && <ReviewBody review={load.review} winner={load.winner} />}
      {load?.kind === 'ready' && load.moments.length > 0 && (
        <Card title="勝負どころ">
          {load.moments.map((m) => (
            <section key={m.day} class={s['moment']} aria-label={`${m.day}日目の勝負どころ`}>
              <h3>
                {m.day}日目（{m.why}）
              </h3>
              <ul class={s['votes']}>
                {m.advices.map((a) => (
                  <li key={a.id}>
                    <Tag tone="advice">{ADVICE_TYPE_LABELS[a.type]}</Tag>
                    <span>{a.text}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </Card>
      )}
      {load?.kind === 'ready' && load.pillar === 'solo' && stats && <Stats stats={stats} />}
    </Page>
  );
}

function ReviewBody({
  review,
  winner,
}: {
  readonly review: ReviewData;
  readonly winner?: 'village' | 'wolf' | undefined;
}) {
  const name = (p: string) => review.players.find((x) => x.player === p)?.name ?? p;
  return (
    <>
      <Card title="結果">
        <p class={s['result']}>
          {winner ? `${winner === 'village' ? '村人陣営' : '人狼陣営'}の勝ち` : '引き分け'}
          {review.won !== undefined && (review.won ? '（あなたの勝ち）' : '（あなたの負け）')}
        </p>
      </Card>
      <Card title="全員の役職">
        <table class={s['table']}>
          <thead>
            <tr>
              <th scope="col">名前</th>
              <th scope="col">役職</th>
              <th scope="col">最後</th>
            </tr>
          </thead>
          <tbody>
            {review.players.map((p) => (
              <tr key={p.player}>
                <th scope="row">
                  {p.name}
                  {p.you && '（あなた）'}
                </th>
                <td>{roleLabel(p.role)}</td>
                <td>{p.alive ? '生存' : '死亡'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card title="人狼度の推移">
        <WolfChart review={review} />
      </Card>
      <Card title="投票の当たり・外れ">
        <p>当たり: {pct(review.hitRate)}</p>
        {review.votes.length === 0 ? (
          <p>投票はありませんでした。</p>
        ) : (
          <ul class={s['votes']}>
            {review.votes.map((v) => (
              <li key={`${v.day}-${v.runoff}`}>
                <span>
                  {v.day}日目{v.runoff ? '（決選）' : ''}: {name(v.target)}（{roleLabel(v.targetRole)}）
                </span>
                <Tag tone={v.hit ? 'advice' : 'contradiction'}>{v.hit ? '当たり' : '外れ'}</Tag>
                {v.reasons.length > 0 && <small class={s['help']}>{v.reasons.join('・')}</small>}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="人狼はどう見えていたか">
        <ul class={s['votes']}>
          {review.wolves.map((w) => (
            <li key={w.player}>
              <span>
                {name(w.player)}: 人狼度 {pct(w.wolf)}（疑わしさ {w.rank}番目）
              </span>
              {w.reasons.length > 0 && <small class={s['help']}>{w.reasons.join('・')}</small>}
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

/** 日ごとのあなたの人狼度（外部ライブラリを使わない SVG。仕様 6.7）。 */
function WolfChart({ review }: { readonly review: ReviewData }) {
  const W = 320;
  const H = 160;
  const pad = { l: 36, r: 8, t: 8, b: 24 };
  const days = review.days;
  const others = review.players.filter((p) => !p.you);
  if (days.length === 0) return <p>推移はありません。</p>;
  const x = (i: number) =>
    pad.l + (days.length === 1 ? (W - pad.l - pad.r) / 2 : (i * (W - pad.l - pad.r)) / (days.length - 1));
  const y = (v: number) => pad.t + (1 - v) * (H - pad.t - pad.b);
  const summary = others
    .map((p) => `${p.name}: ${days.map((d) => pct(d.yours[p.player])).join('→')}`)
    .join('、');
  return (
    <figure class={s['chart']}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`日ごとの人狼度。${summary}`}>
        {[0, 0.5, 1].map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke="var(--color-border)" />
            <text x={pad.l - 6} y={y(v) + 4} text-anchor="end" fill="var(--color-muted)" font-size="10">
              {v * 100}%
            </text>
          </g>
        ))}
        {days.map((d, i) => (
          <text key={d.day} x={x(i)} y={H - 6} text-anchor="middle" fill="var(--color-muted)" font-size="10">
            {d.day}日
          </text>
        ))}
        {others.map((p, i) => {
          const color = LINE_COLORS[i % LINE_COLORS.length];
          const pts = days.map((d, j) => `${x(j)},${y(d.yours[p.player] ?? 0)}`).join(' ');
          return (
            <g key={p.player}>
              <polyline
                points={pts}
                fill="none"
                stroke={color}
                stroke-width={p.role === 'werewolf' ? 3 : 1.5}
              />
              {days.map((d, j) => (
                <circle key={d.day} cx={x(j)} cy={y(d.yours[p.player] ?? 0)} r={2.5} fill={color} />
              ))}
            </g>
          );
        })}
      </svg>
      <figcaption>
        <ul class={s['legend']}>
          {others.map((p, i) => (
            <li key={p.player}>
              <span
                class={s['swatch']}
                style={{ background: LINE_COLORS[i % LINE_COLORS.length] }}
                aria-hidden="true"
              />
              {p.name}
              {p.role === 'werewolf' ? '（人狼）' : ''}
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}

function Stats({ stats }: { readonly stats: SoloStatsView }) {
  const played = stats.rows.filter((r) => r.games > 0);
  return (
    <Card title="戦績">
      <p>
        全体: {stats.totals.all.games}戦 {stats.totals.all.wins}勝（勝率 {pct(stats.totals.all.winRate)}）
      </p>
      {played.length > 0 && (
        <table class={s['table']}>
          <thead>
            <tr>
              <th scope="col">役職</th>
              <th scope="col">難易度</th>
              <th scope="col">対戦</th>
              <th scope="col">勝率</th>
            </tr>
          </thead>
          <tbody>
            {played.map((r) => (
              <tr key={`${r.role}-${r.difficulty}`}>
                <th scope="row">{roleLabel(r.role)}</th>
                <td>{DIFF[r.difficulty]}</td>
                <td>{r.games}</td>
                <td>{pct(r.winRate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
