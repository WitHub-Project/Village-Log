import { useId } from 'preact/hooks';

/**
 * 村の絵（UX-11。ADR 0020）。ホーム・朝の知らせ・夜・決着の画面と、リアルの村の空（UX-20。ADR 0031）の飾りで、読み上げない。
 * 画像を取りに行かず、色を変えるだけで時刻を描き分ける。
 */
/** 星: 横・縦・大きさ。 */
const HIGH_STARS = [
  [40, 96, 1.4],
  [92, 60, 1],
  [150, 112, 1.2],
  [196, 44, 1.5],
  [228, 140, 1],
  [64, 150, 1],
  [362, 40, 1.2],
  [120, 168, 1.1],
] as const;
/** 低い空の星（上に帯や文字を重ねる画面で使う）。 */
const LOW_STARS = [
  [30, 184, 1.4],
  [92, 176, 1],
  [150, 186, 1.2],
  [206, 178, 1.5],
  [236, 196, 1],
  [372, 182, 1.2],
] as const;

interface Look {
  /** 空の色（上から下へ）。 */
  readonly sky: readonly string[];
  readonly far: string;
  readonly mid: string;
  readonly near: string;
  readonly lit: string;
  /** 月か太陽: 横・縦・大きさ・色。 */
  readonly orb?: readonly [x: number, y: number, r: number, color: string];
  readonly stars?: readonly (readonly [x: number, y: number, r: number])[];
  /** 明かりのついた窓: 一部だけか、全部（なければ、どの家も暗い）。 */
  readonly windows?: 'some' | 'all';
}

/** 夜・夜明け（ソロ）と、日暮れ・かがり火・月の出（リアルの議論・投票・夜。UX-20）。 */
const LOOK = {
  night: {
    sky: ['#0c1024', '#2a3157'],
    far: '#232a4b',
    mid: '#171c36',
    near: '#0a0b12',
    lit: '#f0c46a',
    orb: [292, 92, 54, '#f0d595'],
    stars: HIGH_STARS,
    windows: 'some',
  },
  dawn: {
    sky: ['#33405f', '#d98f6a'],
    far: '#6a5b72',
    mid: '#463f59',
    near: '#1d1b2b',
    lit: '#ffe2ad',
    orb: [196, 214, 46, '#ffe2ad'],
  },
  dusk: {
    sky: ['#27304f', '#6d5570', '#d98f6a'],
    far: '#574a66',
    mid: '#3a3450',
    near: '#171522',
    lit: '#f0c46a',
    windows: 'all',
    orb: [196, 226, 40, '#ffe2ad'],
  },
  fire: {
    sky: ['#1a0f1d', '#5a1c2c', '#b5532f'],
    far: '#4a2031',
    mid: '#2e1624',
    near: '#140b13',
    lit: '#f0c46a',
    windows: 'all',
    stars: LOW_STARS,
  },
  moonrise: {
    sky: ['#070a1a', '#16204a', '#2f3f78'],
    far: '#1d2750',
    mid: '#141b3a',
    near: '#080a16',
    lit: '#f0c46a',
    orb: [330, 192, 30, '#f0d595'],
    stars: LOW_STARS,
    windows: 'some',
  },
} as const satisfies Readonly<Record<string, Look>>;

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
  readonly time: keyof typeof LOOK;
  readonly class?: string | undefined;
}) {
  const sky = useId();
  const c: Look = LOOK[time];
  const [ox, oy, r, color] = c.orb ?? [0, 0, 0, ''];
  return (
    <svg class={cls} aria-hidden="true" viewBox="0 0 390 340" preserveAspectRatio="xMidYMax slice">
      <defs>
        <linearGradient id={sky} x1="0" y1="0" x2="0" y2="1">
          {c.sky.map((stop, i) => (
            <stop key={stop} offset={i / (c.sky.length - 1)} stop-color={stop} />
          ))}
        </linearGradient>
      </defs>
      <rect width="390" height="340" fill={`url(#${sky})`} />
      {c.stars?.map(([sx, sy, sr]) => (
        <circle key={sx} cx={sx} cy={sy} r={sr} fill="#efe8da" />
      ))}
      {c.orb && <circle cx={ox} cy={oy} r={r} fill={color} />}
      {/* 月の模様（大きさに合わせる） */}
      {c.stars && c.orb && (
        <g fill="#dcbc78">
          <circle cx={ox - r / 3} cy={oy - r * 0.185} r={r / 6} />
          <circle cx={ox + r * 0.26} cy={oy + r * 0.296} r={r * 0.24} />
          <circle cx={ox + r * 0.222} cy={oy - r * 0.37} r={r * 0.093} />
        </g>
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
              fill={c.windows === 'all' || (c.windows === 'some' && on) ? c.lit : c.near}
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
