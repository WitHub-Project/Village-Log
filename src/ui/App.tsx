import { Link, Route, Router, Switch, useParams } from 'wouter-preact';
import { useHashLocation } from 'wouter-preact/use-hash-location';
import { Button } from './components';
import { Board } from './screens/Board';
import { Home } from './screens/Home';
import { Log } from './screens/Log';
import { Page } from './screens/Page';
import { RealSetup } from './screens/RealSetup';
import { Review } from './screens/Review';
import { Settings } from './screens/Settings';
import { SoloPlay } from './screens/SoloPlay';
import { SoloSetup } from './screens/SoloSetup';

/**
 * アプリの枠（UI-02。設計 10.1）。ハッシュルーターで9つの画面と「見つからないページ」。
 * 進行中のゲームは保存済みなので、戻る操作をしても「続きから」で戻れる。
 */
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
        <Route path="/solo/new" component={SoloSetup} />
        <Route path="/solo/:id" component={SoloPlay} />
        <Route path="/real/new" component={RealSetup} />
        <Route path="/real/:id">
          <GamePage title="リアルのプレイ" />
        </Route>
        <Route path="/game/:id/board" component={Board} />
        <Route path="/game/:id/log" component={Log} />
        <Route path="/game/:id/review" component={Review} />
        <Route path="/settings" component={Settings} />
        <Route component={NotFound} />
      </Switch>
    </Router>
  );
}
