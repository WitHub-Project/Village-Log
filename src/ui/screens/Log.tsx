import { useEffect, useState } from 'preact/hooks';
import { useParams } from 'wouter-preact';
import { loadLog, removeTag, retargetTag, type GameLog, type LogTag } from '@app/log/log';
import { Button, IconButton, Sheet, Tag } from '../components';
import { Page } from './Page';
import s from './screens.module.css';

/** ログ（UI-08。仕様 4.2）。`[日目・時刻] 名前：発言` とタグ。タグの修正・削除と、プレイヤーでの絞り込み。 */
export function Log() {
  const { id } = useParams<{ id: string }>();
  const [log, setLog] = useState<GameLog | null | undefined>();
  const [who, setWho] = useState('all');
  const [editing, setEditing] = useState<LogTag | undefined>();
  const reload = () => void loadLog(id).then((l) => setLog(l ?? null));
  useEffect(reload, [id]);

  if (log === undefined) return <Page title="ログ" />;
  if (log === null)
    return (
      <Page title="ログ">
        <p role="alert">この対局は見つかりません。</p>
      </Page>
    );
  const items = who === 'all' ? log.items : log.items.filter((i) => i.speaker === who);
  return (
    <Page title="ログ">
      <label class={s['field']}>
        プレイヤーで絞り込む
        <select value={who} onChange={(e) => setWho(e.currentTarget.value)}>
          <option value="all">全員</option>
          {log.players.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      {!log.editable && <p class={s['help']}>ソロの対局のタグは見るだけです。</p>}
      {items.length === 0 ? (
        <p>発言はありません。</p>
      ) : (
        <ol class={s['log']} aria-label="発言のログ">
          {items.map((i) => (
            <li key={i.id}>
              <span class={s['logHead']}>
                [{i.day}日目・{i.time}] {i.name}：
              </span>
              {i.text}
              {i.tags.length > 0 && (
                <ul class={s['tags']} aria-label="タグ">
                  {i.tags.map((t) => (
                    <li key={t.factId}>
                      <Tag tone={t.pending ? 'contradiction' : 'neutral'}>
                        {t.label}
                        {t.pending && '（確認待ち）'}
                      </Tag>
                      {log.editable && t.retargetable && (
                        <Button variant="ghost" onClick={() => setEditing(t)}>
                          {`${t.label}を直す`}
                        </Button>
                      )}
                      {log.editable && (
                        <IconButton
                          label={`${t.label}のタグを消す`}
                          onClick={() => void removeTag(id, t.factId).then(reload)}
                        >
                          ×
                        </IconButton>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      )}
      <Sheet
        open={editing !== undefined}
        title={editing ? `「${editing.label}」の相手を直す` : ''}
        onClose={() => setEditing(undefined)}
      >
        <div class={s['entries']}>
          {log.players
            .filter((p) => p.id !== editing?.target)
            .map((p) => (
              <Button
                key={p.id}
                onClick={() => {
                  const t = editing!;
                  setEditing(undefined);
                  void retargetTag(id, t.factId, p.id, Date.now()).then(reload);
                }}
              >
                {p.name}
              </Button>
            ))}
        </div>
      </Sheet>
    </Page>
  );
}
