import { useEffect, useState } from 'preact/hooks';
import { Link, Route, Router, Switch, useParams } from 'wouter-preact';
import { useHashLocation } from 'wouter-preact/use-hash-location';
import { gamePath, homeState, type HomeState } from '@app/shell';
import { Button, Card } from './components';

/**
 * アプリの枠（UI-02。設計 10.1）。ハッシュルーターで9つの画面と「見つからないページ」。
 * 進行中のゲームは保存済みなので、戻る操作をしても「続きから」で戻れる。
 */
function Page({ title, children }: { readonly title: string; readonly children?: preact.ComponentChildren }) {
  useEffect(() => {
    document.title = title === 'Village Log' ? title : `${title} | Village Log`;
  }, [title]);
  return (
    <main
      style={{
        padding: 'var(--space-4)',
        display: 'grid',
        gap: 'var(--space-4)',
        maxWidth: 720,
        margin: '0 auto',
      }}
    >
      <h1>{title}</h1>
      {children}
      {title !== 'Village Log' && (
        <nav aria-label="戻る">
          <Link href="/">ホームへ</Link>
        </nav>
      )}
    </main>
  );
}

function Home() {
  const [state, setState] = useState<HomeState | undefined>();
  useEffect(() => {
    void homeState().then(setState, () => setState({ past: [] }));
  }, []);
  return (
    <Page title="Village Log">
      <p>WEREWOLF GAME STRATEGY</p>
      {state?.continuable && (
        <Card title="続きから">
          <Link href={gamePath(state.continuable)}>
            {state.continuable.pillar === 'solo' ? 'ソロ' : 'リアル'}の対局を続ける
          </Link>
        </Card>
      )}
      <nav aria-label="はじめる" style={{ display: 'grid', gap: 'var(--space-2)' }}>
        <Link href="/solo/new">ソロで遊ぶ</Link>
        <Link href="/real/new">リアルの人狼を支援する</Link>
        <Link href="/settings">設定</Link>
      </nav>
      {state && state.past.length > 0 && (
        <Card title="過去の対局">
          <ul>
            {state.past.map((g) => (
              <li key={g.id}>
                <Link href={`/game/${encodeURIComponent(g.id)}/review`}>
                  {new Date(g.startedAt).toLocaleString('ja-JP')}（{g.pillar === 'solo' ? 'ソロ' : 'リアル'}）
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </Page>
  );
}

function GamePage({ title }: { readonly title: string }) {
  const { id } = useParams<{ id: string }>();
  return (
    <Page title={title}>
      <p>対局 {id}</p>
    </Page>
  );
}

function NotFound() {
  return (
    <Page title="ページが見つかりません">
      <p>アドレスが違うか、ページが移動しました。</p>
      <Link href="/" asChild>
        <Button variant="primary">ホームへ戻る</Button>
      </Link>
    </Page>
  );
}

export function App() {
  return (
    <Router hook={useHashLocation}>
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/solo/new">
          <Page title="ソロの設定" />
        </Route>
        <Route path="/solo/:id">
          <GamePage title="ソロの対戦" />
        </Route>
        <Route path="/real/new">
          <Page title="リアルの村の設定" />
        </Route>
        <Route path="/real/:id">
          <GamePage title="リアルのプレイ" />
        </Route>
        <Route path="/game/:id/board">
          <GamePage title="盤面" />
        </Route>
        <Route path="/game/:id/log">
          <GamePage title="ログ" />
        </Route>
        <Route path="/game/:id/review">
          <GamePage title="振り返り" />
        </Route>
        <Route path="/settings">
          <Page title="設定" />
        </Route>
        <Route component={NotFound} />
      </Switch>
    </Router>
  );
}
