import { useId } from 'preact/hooks';

/**
 * 村の絵（UX-11。ADR 0020）。ホーム・朝の知らせ・夜・決着の画面の飾りで、読み上げない。
 * 画像を取りに行かず、色を変えるだけで夜と夜明けを描き分ける。
 */
const LOOK = {
  night: { sky: ['#0c1024', '#2a3157'], far: '#232a4b', mid: '#171c36', near: '#0a0b12', lit: '#f0c46a' },
  dawn: { sky: ['#33405f', '#d98f6a'], far: '#6a5b72', mid: '#463f59', near: '#1d1b2b', lit: '#ffe2ad' },
} as const;

/** 星: 横・縦・大きさ。 */
const STARS = [
  [40, 96, 1.4],
  [92, 60, 1],
  [150, 112, 1.2],
  [196, 44, 1.5],
  [228, 140, 1],
  [64, 150, 1],
  [362, 40, 1.2],
  [120, 168, 1.1],
] as const;
/** 家: 左・上・幅・高さ・明かりのついた窓（左・右）。 */
const HOUSES = [
  [40, 250, 44, 36, false, true],
  [98, 238, 34, 48, true, false],
  [254, 246, 50, 40, true, true],
  [320, 254, 38, 34, true, false],
] as const;
/** 木: 左・下・幅・高さ。 */
const TREES = [
  [-8, 310, 40, 84],
  [18, 316, 34, 60],
  [212, 300, 26, 50],
  [346, 316, 42, 92],
  [372, 320, 34, 64],
  [140, 302, 22, 40],
] as const;

export function VillageScene({
  time,
  class: cls,
}: {
  readonly time: 'night' | 'dawn';
  readonly class?: string | undefined;
}) {
  const sky = useId();
  const c = LOOK[time];
  const night = time === 'night';
  return (
    <svg class={cls} aria-hidden="true" viewBox="0 0 390 340" preserveAspectRatio="xMidYMax slice">
      <defs>
        <linearGradient id={sky} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color={c.sky[0]} />
          <stop offset="1" stop-color={c.sky[1]} />
        </linearGradient>
      </defs>
      <rect width="390" height="340" fill={`url(#${sky})`} />
      {night ? (
        <>
          {STARS.map(([x, y, r]) => (
            <circle key={x} cx={x} cy={y} r={r} fill="#efe8da" />
          ))}
          <circle cx="292" cy="92" r="54" fill="#f0d595" />
          <circle cx="274" cy="82" r="9" fill="#dcbc78" />
          <circle cx="306" cy="108" r="13" fill="#dcbc78" />
          <circle cx="304" cy="72" r="5" fill="#dcbc78" />
        </>
      ) : (
        <circle cx="196" cy="214" r="46" fill="#ffe2ad" />
      )}
      <path d="M0 232C60 180 110 214 170 196S290 168 390 218V340H0Z" fill={c.far} />
      <path d="M192 226l16-34 16 34z" fill={c.near} />
      <path d="M196 226h24v90h-24z" fill={c.mid} />
      <path d="M204 238h8v14h-8z" fill={c.lit} />
      {HOUSES.map(([x, y, w, h, left, right]) => (
        <g key={x}>
          <path d={`M${x - 6} ${y}L${x + w / 2} ${y - h * 0.62}L${x + w + 6} ${y}Z`} fill={c.near} />
          <rect x={x} y={y} width={w} height={h} fill={c.mid} />
          {[left, right].map((on, i) => (
            <rect
              key={i}
              x={x + w * (0.18 + 0.4 * i)}
              y={y + h * 0.28}
              width={w * 0.2}
              height={h * 0.32}
              fill={night && on ? c.lit : c.near}
            />
          ))}
        </g>
      ))}
      <path d="M0 286C70 268 130 294 200 280S330 272 390 288V340H0Z" fill={c.near} />
      {TREES.map(([x, y, w, h]) => (
        <path key={x} d={`M${x} ${y}l${w / 2} -${h}l${w / 2} ${h}z`} fill={c.near} />
      ))}
    </svg>
  );
}
