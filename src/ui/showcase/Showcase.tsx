import { useState } from 'preact/hooks';
import {
  Avatar,
  Button,
  Card,
  ChatLog,
  Dialog,
  IconButton,
  Sheet,
  Tabs,
  Tag,
  ToastRegion,
  type ChatItem,
  type Personality,
  type ToastItem,
} from '../components';

/** 部品の見本（UI-01。本番に含めない components.html が表示する）。 */
const PEOPLE: { name: string; file: string; personality: Personality }[] = [
  { name: 'アリス', file: 'alice', personality: 'calm' },
  { name: 'サヤ', file: 'chika', personality: 'bold' },
  { name: 'ガク', file: 'gaku', personality: 'careful' },
  { name: 'ハル', file: 'haru', personality: 'chatty' },
];

export function Showcase() {
  const [dialog, setDialog] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [tab, setTab] = useState('board');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [chat, setChat] = useState<ChatItem[]>([
    { id: '1', speaker: 'アリス', text: '占い師COします。ヤマトさんは白でした', personality: 'calm' },
    { id: '2', speaker: 'サヤ', text: '対抗です。ヤマトさんは黒', personality: 'bold' },
  ]);
  const n = toasts.length;
  const addToast = () =>
    setToasts((t) => [
      ...t,
      { id: String(n + 1), text: `通知 ${n + 1}`, tone: n % 2 ? 'advice' : 'contradiction' },
    ]);
  return (
    <main
      style={{
        padding: 'var(--space-4)',
        display: 'grid',
        gap: 'var(--space-4)',
        maxWidth: 720,
        paddingBottom: 240,
      }}
    >
      <h1>部品の見本</h1>
      <Card title="ダイアログ・シート・通知">
        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          <Button onClick={() => setDialog(true)}>ダイアログを開く</Button>
          <Button onClick={() => setSheet(true)}>シートを開く</Button>
          <Button onClick={addToast}>通知を出す</Button>
        </div>
      </Card>
      <Card title="ボタン">
        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          <Button variant="primary">投票する</Button>
          <Button>次へ</Button>
          <Button variant="ghost">あとで</Button>
          <Button variant="danger">取り消す</Button>
          <Button disabled>使えない</Button>
          <IconButton label="設定">⚙</IconButton>
        </div>
      </Card>
      <Card title="タグ">
        <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
          <Tag>確認待ち</Tag>
          <Tag tone="contradiction">矛盾</Tag>
          <Tag tone="advice">アドバイス</Tag>
        </div>
      </Card>
      <Card title="肖像">
        <div style={{ display: 'flex', gap: 'var(--space-3)' }}>
          {PEOPLE.map((p) => (
            <Avatar
              key={p.file}
              src={`/characters/${p.file}-256.webp`}
              name={p.name}
              personality={p.personality}
            />
          ))}
        </div>
      </Card>
      <Card title="タブ">
        <Tabs
          label="画面の切り替え"
          selected={tab}
          onSelect={setTab}
          items={[
            { id: 'board', label: '盤面', content: <p>盤面の中身</p> },
            { id: 'log', label: 'ログ', content: <p>ログの中身</p> },
            { id: 'advice', label: 'アドバイス', content: <p>アドバイスの中身</p> },
          ]}
        />
      </Card>
      <Card title="チャット">
        <ChatLog label="議論" items={chat} />
        <div style={{ marginTop: 'var(--space-3)' }}>
          <Button
            onClick={() =>
              setChat((c) => [
                ...c,
                { id: String(c.length + 1), speaker: 'ダイ', text: '少し考えます', personality: 'careful' },
              ])
            }
          >
            発言を足す
          </Button>
        </div>
      </Card>

      <Dialog
        open={dialog}
        title="投票先の確認"
        onClose={() => setDialog(false)}
        actions={
          <>
            <Button variant="ghost" onClick={() => setDialog(false)}>
              やめる
            </Button>
            <Button variant="primary" onClick={() => setDialog(false)}>
              決める
            </Button>
          </>
        }
      >
        <p>ヤマトさんに投票しますか？</p>
      </Dialog>
      <Sheet open={sheet} title="定型ボタン" onClose={() => setSheet(false)}>
        <Button onClick={() => setSheet(false)}>閉じる</Button>
      </Sheet>
      <ToastRegion items={toasts} />
    </main>
  );
}
