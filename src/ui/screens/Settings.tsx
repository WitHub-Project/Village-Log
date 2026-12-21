import { useEffect, useState } from 'preact/hooks';
import {
  deleteAllData,
  loadSettings,
  RETENTION_CHOICES,
  saveLevel,
  saveRetention,
  versionsInfo,
  type AppSettings,
  type UserLevel,
  type VersionsInfo,
} from '@app/settings';
import { Button, Card, Dialog, ToastRegion, type ToastItem } from '../components';
import { FAIR_PLAY_NOTICE, PRIVACY_NOTICE } from './Home';
import { Page } from './Page';
import s from './screens.module.css';

/** 設定（UI-10。仕様 8）。音声の項目は Phase 2・3 で足す。 */
export function Settings() {
  const [settings, setSettings] = useState<AppSettings | undefined>();
  const [versions, setVersions] = useState<VersionsInfo | undefined>();
  const [confirm, setConfirm] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const notify = (text: string) => setToasts((t) => [...t, { id: `${Date.now()}-${t.length}`, text }]);

  const reload = () => {
    void loadSettings().then(setSettings);
    void versionsInfo().then(setVersions);
  };
  useEffect(reload, []);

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
            <dt>共通ライブラリ（ai-core）</dt>
            <dd>{versions.aiCore}</dd>
            <dt>モデル</dt>
            <dd>{versions.model}</dd>
          </dl>
        </Card>
      )}
      <Card title="大会での注意">
        <p>{FAIR_PLAY_NOTICE}</p>
      </Card>
      <Card title="プライバシー">
        <p>{PRIVACY_NOTICE}</p>
        <p class={s['help']}>保存したものは「すべてのデータを消す」でいつでも消せます。</p>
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
        <p>対局・戦績・設定をすべて消します。元に戻せません。</p>
      </Dialog>
      <ToastRegion items={toasts} />
    </Page>
  );
}
