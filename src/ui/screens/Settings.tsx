import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import {
  deleteAllData,
  deleteModels,
  loadSettings,
  modelsStored,
  RETENTION_CHOICES,
  saveLevel,
  saveRetention,
  saveLight,
  saveVoice,
  lowBattery,
  SPEECH_MODE_LABELS,
  versionsInfo,
  type AppSettings,
  type UserLevel,
  type VersionsInfo,
} from '@app/settings';
import { FAIR_PLAY_NOTICE } from '@app/guide-text';
import { analyticsStopped, setAnalyticsStopped } from '@app/shared/analytics';
import {
  chosenVoiceId,
  createSpeaker,
  japaneseVoices,
  loadTts,
  onVoicesChanged,
  saveTts,
  TTS_DEFAULT,
  type TtsSettings,
} from '@app/shared/tts';
import { HAS_CAST_VOICES } from '@app/shared/line-reader';
import { Button, Card, Dialog, ToastRegion, type ToastItem } from '../components';
import { CastVoices } from './CastVoices';
import { PRIVACY_NOTICE, TO_VOICE } from './Home';
import { Page } from './Page';
import { SiteLinks } from './SiteInfo';
import s from './screens.module.css';

/** 「声を試す」で読む文。 */
const VOICE_SAMPLE = '夜が明けました。昨日の夜の話から始めましょう。';

/** 設定（UI-10・REAL-06。仕様 8）。 */
export function Settings() {
  const [settings, setSettings] = useState<AppSettings | undefined>();
  const [versions, setVersions] = useState<VersionsInfo | undefined>();
  const [confirm, setConfirm] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const notify = (text: string) => setToasts((t) => [...t, { id: `${Date.now()}-${t.length}`, text }]);

  const [stored, setStored] = useState(false);
  const reload = () => {
    void modelsStored().then(setStored, () => setStored(false));
    void loadSettings().then(setSettings);
    void versionsInfo().then(setVersions);
  };
  useEffect(reload, []);
  // ホームの案内の「設定を開く」から来たときは、設定がそろってから「音声入力」まで送る（1回だけ。UX-30）
  const voiceCard = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!settings || (history.state as { to?: string } | null)?.to !== TO_VOICE) return;
    history.replaceState(null, '');
    voiceCard.current?.scrollIntoView({ block: 'start' });
    voiceCard.current?.focus({ preventScroll: true });
  }, [settings]);

  const onLevel = (level: UserLevel) => {
    void saveLevel(level).then(() => {
      setSettings((v) => (v ? { ...v, level } : v));
      notify('アドバイスの水準を変えました');
    });
  };
  const onRetention = (days: number) => {
    void saveRetention(days, Date.now()).then((removed) => {
      setSettings((v) => (v ? { ...v, retentionDays: days } : v));
      notify(removed > 0 ? `保存期間を変え、古い対局を${removed}件消しました` : '保存期間を変えました');
    });
  };
  const onVoice = (on: boolean) => {
    void saveVoice(on).then(() => {
      setSettings((v) => (v ? { ...v, voice: on } : v));
      notify(on ? '音声入力をオンにしました' : '音声入力をオフにしました');
    });
  };
  const [battery, setBattery] = useState(false);
  useEffect(() => void lowBattery().then(setBattery), []);
  const onLight = (on: boolean) => {
    void saveLight(on).then(() => {
      setSettings((v) => (v ? { ...v, light: on } : v));
      notify(on ? '軽量モードにしました' : '軽量モードをやめました');
    });
  };
  const [tts, setTts] = useState<TtsSettings>(TTS_DEFAULT);
  const [voices, setVoices] = useState(japaneseVoices());
  useEffect(() => {
    void loadTts().then(setTts);
    return onVoicesChanged(() => setVoices(japaneseVoices()));
  }, []);
  const applyTts = (next: TtsSettings) => {
    setTts(next);
    void saveTts(next).then(() => notify('読み上げを変えました'));
  };
  const speaker = createSpeaker(tts.voice);
  const onTts = (patch: Partial<TtsSettings>) => applyTts({ ...tts, ...patch });
  const [analytics, setAnalytics] = useState(() => !analyticsStopped());
  const onAnalytics = (on: boolean) => {
    setAnalyticsStopped(!on);
    setAnalytics(on);
    notify(on ? 'アクセス解析をオンにしました' : 'アクセス解析を止めました');
  };
  const onDeleteModels = () => {
    void deleteModels().then(() => {
      reload();
      notify('音声認識のモデルを消しました');
    });
  };
  const onDelete = () => {
    setConfirm(false);
    void deleteAllData().then(() => {
      reload();
      notify('すべてのデータを消しました');
    });
  };

  return (
    <Page title="設定">
      {settings && (
        <>
          <Card title="アドバイス">
            <fieldset class={s['fieldset']}>
              <legend>あなたの慣れ</legend>
              {(
                [
                  ['beginner', '初心者（聞き方・整理の仕方から）'],
                  ['intermediate', '中級者（主張の組み立てまで）'],
                ] as const
              ).map(([v, label]) => (
                <label key={v} class={s['choice']}>
                  <input
                    type="radio"
                    name="level"
                    value={v}
                    checked={settings.level === v}
                    onChange={() => onLevel(v)}
                  />
                  {label}
                </label>
              ))}
            </fieldset>
          </Card>
          <Card title="音声入力" target={voiceCard}>
            <label class={s['choice']}>
              <input
                type="checkbox"
                checked={settings.voice}
                onChange={(e) => onVoice(e.currentTarget.checked)}
              />
              音声入力を使う（一人で遊ぶときと、リアルの村）
            </label>
            <p class={s['help']}>
              音声認識の方式:{' '}
              {settings.speechMode
                ? `${SPEECH_MODE_LABELS[settings.speechMode]}（自動で選びました）`
                : 'まだ調べていません（リアルの村を開くと自動で選びます）'}
            </p>
            <p class={s['help']}>音声は端末の中だけで文字にし、保存も送信もしません。</p>
            {stored && (
              <>
                <p class={s['help']}>
                  音声認識のモデル（約160MB）が端末にあります。消しても、次に音声入力を始めるときに取り直せます。
                </p>
                <Button variant="ghost" onClick={onDeleteModels}>
                  音声認識のモデルを消す
                </Button>
              </>
            )}
          </Card>
          <Card title="読み上げ">
            <label class={s['choice']}>
              <input
                type="checkbox"
                checked={tts.real}
                onChange={(e) => onTts({ real: e.currentTarget.checked })}
              />
              リアルの村で、矛盾とアドバイスの先頭1件を読み上げる（同じ内容は1日1回）
            </label>
            <label class={s['choice']}>
              <input
                type="checkbox"
                checked={tts.solo}
                onChange={(e) => onTts({ solo: e.currentTarget.checked })}
              />
              ソロで CPU のセリフを読み上げる{HAS_CAST_VOICES && '（一人ずつ違う声で話します）'}
            </label>
            {HAS_CAST_VOICES && <CastVoices />}
            {voices.length > 1 && (
              <label class={s['field']}>
                {HAS_CAST_VOICES ? '声（リアルの村と、CPU の声を使えないとき）' : '声'}
                <select
                  value={chosenVoiceId(tts.voice)}
                  onChange={(e) => {
                    const v = e.currentTarget.value;
                    const { voice: _v, ...rest } = tts;
                    applyTts(v ? { ...rest, voice: v } : rest);
                  }}
                >
                  <option value="">自動（日本語の声）</option>
                  {voices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {voices.length === 1 && (
              <p class={s['help']}>声: {voices[0]!.name}（この端末で使える日本語の声は1つです）</p>
            )}
            {voices.length === 0 && (
              <p class={s['help']}>この端末には日本語の読み上げの声が見つかりません。</p>
            )}
            {speaker.available && (
              <>
                <Button variant="ghost" onClick={() => speaker.tryOut(VOICE_SAMPLE)}>
                  声を試す
                </Button>
                <p class={s['help']}>
                  音が出ないときは、端末の音量と、消音（マナー）モードになっていないかを確かめてください。
                </p>
              </>
            )}
          </Card>
          <Card title="電池">
            <label class={s['choice']}>
              <input
                type="checkbox"
                checked={settings.light}
                onChange={(e) => onLight(e.currentTarget.checked)}
              />
              軽量モード（手入力だけ。音声認識を読み込まない）
            </label>
            {battery && !settings.light && (
              <p class={s['help']}>電池が少なくなっています。軽量モードにすると長持ちします。</p>
            )}
          </Card>
          <Card title="データ">
            <label class={s['field']}>
              対局の保存期間
              <select
                value={String(settings.retentionDays)}
                onChange={(e) => onRetention(Number(e.currentTarget.value))}
              >
                {RETENTION_CHOICES.map((d) => (
                  <option key={d} value={String(d)}>
                    {d}日
                  </option>
                ))}
              </select>
            </label>
            <p class={s['help']}>
              終わってからこの日数を過ぎた対局は、次に開いたときに自動で消えます。終えていない対局と戦績は消えません。
            </p>
            <p class={s['help']}>記録は端末の中だけに保存し、外へ送りません。</p>
            <Button variant="danger" onClick={() => setConfirm(true)}>
              すべてのデータを消す
            </Button>
          </Card>
        </>
      )}
      {versions && (
        <Card title="使っている版">
          <dl class={s['versions']}>
            <dt>アプリ</dt>
            <dd>{versions.app}</dd>
            <dt>配信データ</dt>
            <dd>
              {Object.keys(versions.content).length === 0
                ? 'まだ読み込んでいません'
                : Object.entries(versions.content)
                    .map(([k, v]) => `${k} ${v}`)
                    .join('、')}
            </dd>
            <dt>共通ライブラリ（witcore）</dt>
            <dd>{versions.aiCore}</dd>
            <dt>モデル</dt>
            <dd>{versions.model}</dd>
          </dl>
        </Card>
      )}
      <Card title="大会での注意">
        <p>{FAIR_PLAY_NOTICE}</p>
      </Card>
      <Card title="アクセス解析">
        <label class={s['choice']}>
          <input type="checkbox" checked={analytics} onChange={(e) => onAnalytics(e.currentTarget.checked)} />
          アクセス解析に協力する
        </label>
        <p class={s['help']}>
          アプリを良くするため、画面を開いたときに Google アナリティクス（Google
          LLC）へ、画面の種類と、端末ごと・開いた回ごとのランダムな番号を送ります。通信に付く IP
          アドレスとブラウザの情報も届きます。Cookie
          は使いません。音声・発言のログ・推理の結果・名前は送りません。
        </p>
      </Card>
      <Card title="プライバシー">
        <p>{PRIVACY_NOTICE}</p>
        <p class={s['help']}>保存したものは「すべてのデータを消す」でいつでも消せます。</p>
      </Card>
      <Card title="このサイトの情報">
        <SiteLinks />
      </Card>
      <Card title="ライセンス">
        <p>
          <a href="/THIRD_PARTY_NOTICES.txt" target="_blank" rel="noopener" class={s['link']}>
            第三者のソフトウェアのライセンス
          </a>
        </p>
      </Card>
      <Dialog
        open={confirm}
        title="すべてのデータを消しますか？"
        onClose={() => setConfirm(false)}
        actions={
          <>
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              やめる
            </Button>
            <Button variant="danger" onClick={onDelete}>
              消す
            </Button>
          </>
        }
      >
        <p>対局・戦績・設定と、保存した音声認識と CPU の声のモデルをすべて消します。元に戻せません。</p>
      </Dialog>
      <ToastRegion items={toasts} />
    </Page>
  );
}
