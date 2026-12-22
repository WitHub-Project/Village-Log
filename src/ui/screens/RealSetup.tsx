import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useLocation } from 'wouter-preact';
import { loadRealSetup, startRealSetup, type RealSetupData } from '@app/real/start';
import {
  MANUAL,
  prepareRealGame,
  REAL_ROLES,
  regulationOf,
  resizeSeats,
  roleLabel,
  seatPositions,
  type RealChoice,
} from '@app/real/setup';
import { Button, Card } from '../components';
import { Page } from './Page';
import s from './screens.module.css';

const SHAPES = [
  ['round', '円卓'],
  ['long', '長机'],
  ['ushape', 'コの字'],
] as const;
const FIRST_SEER = [
  ['random-white', 'ランダムな白'],
  ['free', '自由に占う'],
  ['none', 'なし'],
] as const;

/** リアルの村の設定（REAL-03。仕様 2.3・4.1・8）。 */
export function RealSetup() {
  const [data, setData] = useState<RealSetupData | undefined>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void loadRealSetup().then(setData, () => setFailed(true));
  }, []);
  return (
    <Page title="リアルの村の設定">
      {failed && <p role="alert">配信データを読み込めませんでした。</p>}
      {data && <RealSetupForm data={data} />}
    </Page>
  );
}

function RealSetupForm({ data }: { readonly data: RealSetupData }) {
  const { options } = data;
  const [choice, setChoice] = useState<RealChoice>(data.initial);
  const [, navigate] = useLocation();
  const set = (patch: Partial<RealChoice>) => setChoice((c) => ({ ...c, ...patch }));
  const reg = regulationOf(choice, options);
  const n = reg ? REAL_ROLES.reduce((k, r) => k + reg.roles[r], 0) : choice.seats.length;
  const check = useMemo(() => prepareRealGame(choice, options), [choice, options]);
  /** 始めようとしたか。それまでは、まだ書いていない欄を誤りとして出さない（UX-11）。 */
  const [tried, setTried] = useState(false);
  const errors = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (tried) errors.current?.scrollIntoView({ block: 'center' });
  }, [tried]);
  const seats = seatPositions(choice.seats.length, choice.tableShape);
  const focusSeat = (i: number) => document.getElementById(`seat-name-${i}`)?.focus();
  const seatLabel = (i: number) =>
    `席${i + 1}${i === 0 ? (choice.mode === 'assist' ? '（あなた）' : '（最初の人）') : ''}`;

  return (
    <form
      class={s['form']}
      onSubmit={(e) => {
        e.preventDefault();
        if (!check.ok) {
          setTried(true);
          errors.current?.scrollIntoView({ block: 'center' });
          return;
        }
        void startRealSetup(choice, options).then((r) => {
          if (r.ok && r.id) navigate(`/real/${encodeURIComponent(r.id)}`);
        });
      }}
    >
      <Card title="人数と役職・ルール">
        <label class={s['field']}>
          構成
          <select
            value={choice.regulationId}
            onChange={(e) => {
              const id = e.currentTarget.value;
              const p = options.presets.find((x) => x.id === id);
              const roles = p?.roles ?? choice.roles ?? options.defaults.roles!;
              const total = REAL_ROLES.reduce((k, r) => k + roles[r], 0);
              set({
                regulationId: id,
                roles,
                seats: resizeSeats(choice.seats, total),
                ...(p
                  ? {
                      firstNightSeer: p.firstNightSeer,
                      firstNightAttack: p.firstNightAttack,
                      consecutiveGuard: p.consecutiveGuard,
                    }
                  : {}),
              });
            }}
          >
            {options.presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            <option value={MANUAL}>手動で決める</option>
          </select>
        </label>
        {choice.regulationId === MANUAL && choice.roles ? (
          <fieldset class={s['roles']}>
            <legend>役職の人数</legend>
            {REAL_ROLES.map((r) => (
              <label key={r} class={s['field']}>
                {roleLabel(r)}
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={15}
                  value={choice.roles![r]}
                  onInput={(e) => {
                    const roles = { ...choice.roles!, [r]: Math.max(0, Number(e.currentTarget.value) || 0) };
                    const total = REAL_ROLES.reduce((k, x) => k + roles[x], 0);
                    set({ roles, seats: resizeSeats(choice.seats, Math.min(total, 15)) });
                  }}
                />
              </label>
            ))}
          </fieldset>
        ) : (
          reg && (
            <p class={s['help']}>
              {REAL_ROLES.filter((r) => reg.roles[r] > 0)
                .map((r) => `${roleLabel(r)}${reg.roles[r]}`)
                .join('・')}
            </p>
          )
        )}
        <label class={s['field']}>
          初日の占い
          <select
            value={choice.firstNightSeer}
            onChange={(e) => set({ firstNightSeer: e.currentTarget.value as RealChoice['firstNightSeer'] })}
          >
            {FIRST_SEER.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label class={s['choice']}>
          <input
            type="checkbox"
            checked={choice.firstNightAttack}
            onChange={(e) => set({ firstNightAttack: e.currentTarget.checked })}
          />
          初日の夜に襲撃がある
        </label>
        <label class={s['choice']}>
          <input
            type="checkbox"
            checked={choice.consecutiveGuard}
            onChange={(e) => set({ consecutiveGuard: e.currentTarget.checked })}
          />
          同じ人を続けて守ってよい
        </label>
      </Card>

      <Card title="利用モード">
        <fieldset class={s['fieldset']}>
          <legend class={s['visuallyHidden']}>利用モード</legend>
          <label class={s['choice']}>
            <input
              type="radio"
              name="mode"
              checked={choice.mode === 'assist'}
              onChange={() => set({ mode: 'assist' })}
            />
            支援（自分も参加して、推理とアドバイスを見る）
          </label>
          <label class={s['choice']}>
            <input
              type="radio"
              name="mode"
              checked={choice.mode === 'recorder'}
              onChange={() => set({ mode: 'recorder' })}
            />
            記録係（参加せずに記録する。自分の役職は入れない）
          </label>
        </fieldset>
      </Card>

      <Card title="座席">
        <fieldset class={s['fieldset']}>
          <legend>テーブルの形</legend>
          {SHAPES.map(([v, label]) => (
            <label key={v} class={s['choice']}>
              <input
                type="radio"
                name="shape"
                checked={choice.tableShape === v}
                onChange={() => set({ tableShape: v })}
              />
              {label}
            </label>
          ))}
        </fieldset>
        <p class={s['help']}>
          {choice.mode === 'assist' ? 'あなた' : '最初の人'}から時計回りに、席をタップして名前を入れます（{n}
          席）。
        </p>
        {/* 座席の図はタップで名前の欄へ移る近道（読み上げでは下の名前の欄を使う） */}
        <svg class={s['seatMap']} viewBox="-1.3 -1.3 2.6 2.6" aria-hidden="true" data-testid="seat-map">
          {choice.tableShape === 'round' ? (
            <circle r="0.7" fill="var(--color-surface-2)" />
          ) : (
            <rect x="-0.9" y="-0.45" width="1.8" height="0.9" rx="0.08" fill="var(--color-surface-2)" />
          )}
          {seats.map((p, i) => (
            <g key={i} data-seat={i + 1} onClick={() => focusSeat(i)} class={s['seatDot']}>
              <circle cx={p.x * 1.1} cy={p.y * 1.1} r="0.16" />
              <text
                x={p.x * 1.1}
                y={p.y * 1.1 + 0.05}
                text-anchor="middle"
                font-size="0.14"
                aria-hidden="true"
              >
                {choice.seats[i]?.name.slice(0, 3) || i + 1}
              </text>
            </g>
          ))}
        </svg>
        <ol class={s['seatList']}>
          {choice.seats.map((seat, i) => (
            <li key={i}>
              <label class={s['field']}>
                {seatLabel(i)}の名前
                <input
                  id={`seat-name-${i}`}
                  type="text"
                  value={seat.name}
                  onInput={(e) => {
                    const v = e.currentTarget.value;
                    set({ seats: choice.seats.map((x, j) => (j === i ? { ...x, name: v } : x)) });
                  }}
                />
              </label>
              <label class={s['field']}>
                読み（任意）
                <input
                  type="text"
                  value={seat.reading ?? ''}
                  onInput={(e) => {
                    const v = e.currentTarget.value;
                    set({ seats: choice.seats.map((x, j) => (j === i ? { ...x, reading: v } : x)) });
                  }}
                />
              </label>
            </li>
          ))}
        </ol>
      </Card>

      {choice.mode === 'assist' && reg && (
        <Card title="あなたの役職">
          <p class={s['help']}>役職名はこの設定の画面にだけ出します。ゲームの画面では★で示します。</p>
          <label class={s['field']}>
            役職
            <select
              value={choice.yourRole ?? ''}
              onChange={(e) => {
                const v = e.currentTarget.value as RealChoice['yourRole'];
                const { yourRole: _r, mates: _m, ...rest } = choice;
                setChoice(v ? { ...rest, yourRole: v } : rest);
              }}
            >
              <option value="">選んでください</option>
              {REAL_ROLES.filter((r) => reg.roles[r] > 0).map((r) => (
                <option key={r} value={r}>
                  {roleLabel(r)}
                </option>
              ))}
            </select>
          </label>
          {choice.yourRole === 'werewolf' && (
            <fieldset class={s['fieldset']}>
              <legend>人狼の仲間（{reg.roles.werewolf - 1}人）</legend>
              {choice.seats.map((seat, i) =>
                i === 0 ? null : (
                  <label key={i} class={s['choice']}>
                    <input
                      type="checkbox"
                      checked={choice.mates?.includes(i) ?? false}
                      onChange={(e) => {
                        const on = e.currentTarget.checked;
                        const mates = (choice.mates ?? []).filter((m) => m !== i);
                        set({ mates: on ? [...mates, i] : mates });
                      }}
                    />
                    {seat.name || `席${i + 1}`}
                  </label>
                ),
              )}
            </fieldset>
          )}
        </Card>
      )}

      {tried && !check.ok && (
        <div role="alert" ref={errors}>
          <ul class={s['errors']} aria-label="直すところ">
            {check.errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}
      <div class={s['startBar']}>
        <Button type="submit" variant="primary">
          この村で始める
        </Button>
      </div>
    </form>
  );
}
