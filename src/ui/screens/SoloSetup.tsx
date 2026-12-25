import { useEffect, useMemo, useState } from 'preact/hooks';
import { useLocation } from 'wouter-preact';
import { loadSoloSetup, startSoloSetup, type SoloSetupData } from '@app/solo/pending';
import {
  MANUAL,
  NICKNAME_MAX,
  prepareSoloGame,
  regulationOf,
  roleLabel,
  ROUNDS_MAX,
  ROUNDS_MIN,
  SOLO_ROLES,
  type SoloChoice,
} from '@app/solo/setup';
import { HAS_CAST_VOICES } from '@app/shared/line-reader';
import { loadTts, saveTts, TTS_DEFAULT, type TtsSettings } from '@app/shared/tts';
import { Avatar, Button, Segment } from '../components';
import { Page } from './Page';
import s from './screens.module.css';

const DIFFICULTIES = [
  ['easy', '初級'],
  ['normal', '中級'],
  ['hard', '上級'],
] as const;
const MODES = [
  ['practice', '練習'],
  ['battle', '対戦'],
] as const;
const MODE_HELP = {
  practice: '推理とアドバイスを見ながら進めます。',
  battle: '自分の力で推理します。推理は終わってから見られます。',
} as const;

/** ソロの設定（UI-04・UX-11。仕様 6.2）。よく変えるものだけを1画面に出し、残りはたたんでおく。 */
export function SoloSetup() {
  const [data, setData] = useState<SoloSetupData | undefined>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void loadSoloSetup().then(setData, () => setFailed(true));
  }, []);
  return (
    <Page title="ソロの設定">
      {failed && <p role="alert">配信データを読み込めませんでした。通信を確かめてください。</p>}
      {data && <SoloSetupForm data={data} />}
    </Page>
  );
}

function SoloSetupForm({ data }: { readonly data: SoloSetupData }) {
  const { options } = data;
  const [choice, setChoice] = useState<SoloChoice>(data.initial);
  const [, navigate] = useLocation();
  const [tts, setTts] = useState<TtsSettings>(TTS_DEFAULT);
  useEffect(() => void loadTts().then(setTts), []);
  const set = (patch: Partial<SoloChoice>) => setChoice((c) => ({ ...c, ...patch }));
  const manual = choice.regulationId === MANUAL;
  const reg = regulationOf(choice, options);
  const check = useMemo(() => prepareSoloGame(choice, options, 'check', 1), [choice, options]);
  const total = reg ? SOLO_ROLES.reduce((n, r) => n + reg.roles[r], 0) : 0;
  const picked = choice.cpu === 'auto' ? [] : choice.cpu;
  // 手動の構成や CPU の選択が残っているときは、始めから開いておく
  const [more, setMore] = useState(manual || choice.cpu !== 'auto' || !check.ok);

  const start = () => {
    void startSoloSetup(choice, options).then((r) => {
      if (r.ok) navigate(`/solo/${encodeURIComponent(r.game.id)}`);
    });
  };
  const usePreset = (id: string) => {
    const preset = options.presets.find((p) => p.id === id);
    if (preset) set({ regulationId: id, roles: preset.roles });
  };

  return (
    <form
      class={s['form']}
      onSubmit={(e) => {
        e.preventDefault();
        start();
      }}
    >
      <Segment
        legend="人数"
        note={total > 0 ? `あなた + CPU ${total - 1}人` : undefined}
        name="players"
        options={options.presets.map((p) => [p.id, p.name, p.name.replace('人村', '')] as const)}
        value={choice.regulationId}
        onChange={usePreset}
      />
      {reg && (
        <ul class={s['cast']} aria-label="役職の内訳">
          {SOLO_ROLES.filter((r) => reg.roles[r] > 0).map((r) => (
            <li key={r} data-role={r}>
              <span class={s['cards']} aria-hidden="true">
                {Array.from({ length: Math.min(reg.roles[r], 12) }, (_, i) => (
                  <span key={i}>{roleLabel(r).slice(0, 1)}</span>
                ))}
              </span>
              {roleLabel(r)}
              <span class={s['visuallyHidden']}>{reg.roles[r]}人</span>
            </li>
          ))}
        </ul>
      )}
      <Segment
        legend="モード"
        help={MODE_HELP[choice.mode]}
        name="mode"
        options={MODES}
        value={choice.mode}
        onChange={(mode) => set({ mode })}
      />
      <Segment
        legend="難易度"
        name="difficulty"
        options={DIFFICULTIES}
        value={choice.difficulty}
        onChange={(difficulty) => set({ difficulty })}
      />
      <label class={`${s['field']} ${s['strongField']}`}>
        あなたの役職
        <select
          value={choice.yourRole}
          onChange={(e) => set({ yourRole: e.currentTarget.value as SoloChoice['yourRole'] })}
        >
          <option value="auto">おまかせで配る</option>
          {SOLO_ROLES.filter((r) => !reg || reg.roles[r] > 0).map((r) => (
            <option key={r} value={r}>
              {roleLabel(r)}（練習）
            </option>
          ))}
        </select>
      </label>

      <details class={s['more']} open={more} onToggle={(e) => setMore(e.currentTarget.open)}>
        <summary>
          <span>
            くわしい設定
            <small>呼び名・{choice.rounds}ラウンド・読み上げ・役職の人数・CPU の顔ぶれ</small>
          </span>
        </summary>
        <div class={s['moreBody']}>
          <label class={s['field']}>
            あなたのニックネーム
            <input
              type="text"
              value={choice.nickname ?? ''}
              placeholder="あなた"
              autoComplete="nickname"
              onInput={(e) => set({ nickname: e.currentTarget.value })}
            />
            <small class={s['help']}>
              CPU があなたを呼ぶ名前です（{NICKNAME_MAX}文字まで。空なら「あなた」）。
            </small>
          </label>
          <label class={s['field']}>
            1日の議論（ラウンド）
            <select
              value={String(choice.rounds)}
              onChange={(e) => set({ rounds: Number(e.currentTarget.value) })}
            >
              {Array.from({ length: ROUNDS_MAX - ROUNDS_MIN + 1 }, (_, i) => ROUNDS_MIN + i).map((n) => (
                <option key={n} value={String(n)}>
                  {n}ラウンド
                </option>
              ))}
            </select>
          </label>
          <label class={s['choice']}>
            <input
              type="checkbox"
              checked={tts.solo}
              onChange={(e) => {
                const next = { ...tts, solo: e.currentTarget.checked };
                setTts(next);
                void saveTts(next);
              }}
            />
            CPU のセリフを読み上げる
            {HAS_CAST_VOICES
              ? '（一人ずつ違う声で話します。はじめに約10MBを端末に保存します。声は設定の画面で試せます）'
              : '（声は設定の画面で試せます）'}
          </label>
          <label class={s['choice']}>
            <input
              type="checkbox"
              checked={manual}
              onChange={(e) =>
                e.currentTarget.checked
                  ? set({ regulationId: MANUAL, roles: reg?.roles ?? options.defaults.roles! })
                  : usePreset(options.defaults.regulationId)
              }
            />
            役職の人数を手動で決める
          </label>
          {manual && choice.roles && (
            <fieldset class={s['roles']}>
              <legend>役職の人数</legend>
              {SOLO_ROLES.map((r) => (
                <label key={r} class={s['field']}>
                  {roleLabel(r)}
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={12}
                    value={choice.roles![r]}
                    onInput={(e) =>
                      set({
                        roles: { ...choice.roles!, [r]: Math.max(0, Number(e.currentTarget.value) || 0) },
                      })
                    }
                  />
                </label>
              ))}
            </fieldset>
          )}
          <Segment
            legend={`CPU のキャラクター（${Math.max(0, total - 1)}人）`}
            name="cpu"
            options={[
              ['auto', 'おまかせ'],
              ['pick', '自分で選ぶ'],
            ]}
            value={choice.cpu === 'auto' ? 'auto' : 'pick'}
            onChange={(v) => set({ cpu: v === 'auto' ? 'auto' : [] })}
          />
          {choice.cpu !== 'auto' && (
            <ul class={s['characters']} aria-label="キャラクター">
              {options.characters.map((c) => {
                const on = picked.includes(c.id);
                return (
                  <li key={c.id}>
                    <label class={s['character']}>
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() =>
                          set({ cpu: on ? picked.filter((x) => x !== c.id) : [...picked, c.id] })
                        }
                      />
                      <Avatar src={`/${c.portrait.small}`} name="" personality={c.personality} size={40} />
                      <span>
                        {c.name}
                        <small class={s['help']}> {c.subtitle}</small>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </details>

      <div class={s['startBar']}>
        {!check.ok && (
          <div role="alert">
            <ul class={s['errors']} aria-label="直すところ">
              {check.errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </div>
        )}
        <Button type="submit" variant="primary" disabled={!check.ok}>
          {total}人村で始める
        </Button>
      </div>
    </form>
  );
}
