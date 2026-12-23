import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useLocation } from 'wouter-preact';
import { loadRealSetup, startRealSetup, type RealSetupData } from '@app/real/start';
import {
  changeMode,
  clearNames,
  hasNames,
  MANUAL,
  moveSeat,
  prepareRealGame,
  REAL_ROLES,
  regulationOf,
  resizeChoice,
  restoreNames,
  roleLabel,
  type RealChoice,
  type RealSeatInput,
} from '@app/real/setup';
import { Button, Card } from '../components';
import { SeatArrange } from '../components/SeatArrange';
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
  /** 「名前を全部消す」で消す前の席。名前を書き始めるまでは戻せる（UX-17）。 */
  const [wiped, setWiped] = useState<readonly RealSeatInput[] | undefined>();
  const named = hasNames(choice);
  /** 始めようとしたか。それまでは、まだ書いていない欄を誤りとして出さない（UX-11）。 */
  const [tried, setTried] = useState(false);
  const errors = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (tried) errors.current?.scrollIntoView({ block: 'center' });
  }, [tried]);
  const seatNo = (seat: RealSeatInput, i: number) => seat.no ?? i + 1;
  const seatLabel = (seat: RealSeatInput, i: number) =>
    `席${seatNo(seat, i)}${i === 0 ? (choice.mode === 'assist' ? '（あなた）' : '（最初の人）') : ''}`;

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
              setChoice({
                ...resizeChoice(choice, total),
                regulationId: id,
                roles,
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
                    setChoice({ ...resizeChoice(choice, Math.min(total, 15)), roles });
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
              onChange={() => setChoice(changeMode(choice, 'assist'))}
            />
            支援（自分も参加して、推理とアドバイスを見る）
          </label>
          <label class={s['choice']}>
            <input
              type="radio"
              name="mode"
              checked={choice.mode === 'recorder'}
              onChange={() => setChoice(changeMode(choice, 'recorder'))}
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
          {n}席。手前が{choice.mode === 'assist' ? 'あなた' : '最初の人'}
          で、時計回りに並びます。席をドラッグすると動かせます。
        </p>
        <SeatArrange
          seats={choice.seats}
          shape={choice.tableShape}
          onTap={(no) => document.getElementById(`seat-name-${no}`)?.focus()}
          onMove={(from, to) => setChoice((c) => moveSeat(c, from, to))}
        />
        <p class={s['help']}>名前は書かなくてもかまいません。書かない席は番号で呼びます。</p>
        <div class={s['buttons']}>
          <Button
            disabled={!named}
            onClick={() => {
              setWiped(choice.seats);
              setChoice(clearNames(choice));
            }}
          >
            名前を全部消す
          </Button>
          {wiped && !named && (
            <Button variant="ghost" onClick={() => setChoice(restoreNames(choice, wiped))}>
              元に戻す
            </Button>
          )}
        </div>
        <ul class={s['seatList']}>
          {choice.seats.map((seat, i) => (
            <li key={seatNo(seat, i)}>
              <label class={s['field']}>
                {seatLabel(seat, i)}の名前
                <input
                  id={`seat-name-${seatNo(seat, i)}`}
                  type="text"
                  placeholder={String(seatNo(seat, i))}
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
        </ul>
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
                    {seat.name.trim() || `席${seatNo(seat, i)}`}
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
