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
import { loadTts, saveTts, TTS_DEFAULT, type TtsSettings } from '@app/shared/tts';
import { Avatar, Button, Card } from '../components';
import { Page } from './Page';
import s from './screens.module.css';

const DIFFICULTY_LABELS = { easy: '初級', normal: '中級', hard: '上級' } as const;

/** ソロの設定（UI-04。仕様 6.2）。読み上げは Phase 3 まで出さない。 */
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
  const reg = regulationOf(choice, options);
  const check = useMemo(() => prepareSoloGame(choice, options, 'check', 1), [choice, options]);
  const cpuCount = reg ? SOLO_ROLES.reduce((n, r) => n + reg.roles[r], 0) - 1 : 0;
  const picked = choice.cpu === 'auto' ? [] : choice.cpu;

  const start = () => {
    void startSoloSetup(choice, options).then((r) => {
      if (r.ok) navigate(`/solo/${encodeURIComponent(r.game.id)}`);
    });
  };

  return (
    <form
      class={s['form']}
      onSubmit={(e) => {
        e.preventDefault();
        start();
      }}
    >
      <Card title="あなた">
        <label class={s['field']}>
          あなたのニックネーム
          <input
            type="text"
            value={choice.nickname ?? ''}
            placeholder="あなた"
            autoComplete="nickname"
            onInput={(e) => set({ nickname: e.currentTarget.value })}
          />
        </label>
        <p class={s['help']}>CPU があなたを呼ぶ名前です（{NICKNAME_MAX}文字まで。空なら「あなた」）。</p>
      </Card>

      <Card title="人数と役職">
        <label class={s['field']}>
          構成
          <select
            value={choice.regulationId}
            onChange={(e) => {
              const id = e.currentTarget.value;
              const preset = options.presets.find((p) => p.id === id);
              set({ regulationId: id, ...(preset ? { roles: preset.roles } : {}) });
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
                    set({ roles: { ...choice.roles!, [r]: Math.max(0, Number(e.currentTarget.value) || 0) } })
                  }
                />
              </label>
            ))}
          </fieldset>
        ) : (
          reg && (
            <p class={s['help']}>
              {SOLO_ROLES.filter((r) => reg.roles[r] > 0)
                .map((r) => `${roleLabel(r)}${reg.roles[r]}`)
                .join('・')}
            </p>
          )
        )}
        <label class={s['field']}>
          あなたの役職
          <select
            value={choice.yourRole}
            onChange={(e) => set({ yourRole: e.currentTarget.value as SoloChoice['yourRole'] })}
          >
            <option value="auto">おまかせ（配布）</option>
            {SOLO_ROLES.filter((r) => !reg || reg.roles[r] > 0).map((r) => (
              <option key={r} value={r}>
                {roleLabel(r)}（練習）
              </option>
            ))}
          </select>
        </label>
      </Card>

      <Card title="進め方">
        <fieldset class={s['fieldset']}>
          <legend>難易度</legend>
          {(['easy', 'normal', 'hard'] as const).map((d) => (
            <label key={d} class={s['choice']}>
              <input
                type="radio"
                name="difficulty"
                checked={choice.difficulty === d}
                onChange={() => set({ difficulty: d })}
              />
              {DIFFICULTY_LABELS[d]}
            </label>
          ))}
        </fieldset>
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
        <fieldset class={s['fieldset']}>
          <legend>モード</legend>
          <label class={s['choice']}>
            <input
              type="radio"
              name="mode"
              checked={choice.mode === 'battle'}
              onChange={() => set({ mode: 'battle' })}
            />
            対戦（推理は終わってから見る）
          </label>
          <label class={s['choice']}>
            <input
              type="radio"
              name="mode"
              checked={choice.mode === 'practice'}
              onChange={() => set({ mode: 'practice' })}
            />
            練習（推理とアドバイスを見ながら）
          </label>
        </fieldset>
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
          CPU のセリフを読み上げる（声は設定の画面で選べます）
        </label>
      </Card>

      <Card title="CPU">
        <fieldset class={s['fieldset']}>
          <legend>CPU のキャラクター（{cpuCount}人）</legend>
          <label class={s['choice']}>
            <input
              type="radio"
              name="cpu"
              checked={choice.cpu === 'auto'}
              onChange={() => set({ cpu: 'auto' })}
            />
            おまかせ
          </label>
          <label class={s['choice']}>
            <input
              type="radio"
              name="cpu"
              checked={choice.cpu !== 'auto'}
              onChange={() => set({ cpu: [] })}
            />
            自分で選ぶ
          </label>
        </fieldset>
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
                      onChange={() => set({ cpu: on ? picked.filter((x) => x !== c.id) : [...picked, c.id] })}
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
      </Card>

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
        この設定で始める
      </Button>
    </form>
  );
}
