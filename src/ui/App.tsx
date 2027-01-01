import { useEffect } from 'preact/hooks';
import { Link, Route, Router, Switch } from 'wouter-preact';
import { trackScreen } from '@app/shared/analytics';
import { appUpdates } from '@app/shared/pwa';
import { syncHead } from '@app/site/head';
import { Button } from './components';
import { AppHeader } from './components/Header';
import { useAppLocation } from './location';
import { Archive } from './screens/Archive';
import { Board } from './screens/Board';
import { Contact } from './screens/Contact';
import { Guide } from './screens/Guide';
import { Home } from './screens/Home';
import { Log } from './screens/Log';
import { Page } from './screens/Page';
import { RealPlay } from './screens/RealPlay';
import { RealSetup } from './screens/RealSetup';
import { Review } from './screens/Review';
import { Roles } from './screens/Roles';
import { Settings } from './screens/Settings';
import { INFO_PAGES, InfoScreen } from './screens/SiteInfo';
import { SoloPlay } from './screens/SoloPlay';
import { SoloSetup } from './screens/SoloSetup';

/**
 * アプリの枠（UI-02。設計 10.1）。12の画面と、サイトの情報の5つのページ（UX-22）と「見つからないページ」。
 * 読み物のページは自分の URL を持ち、ゲームと設定の画面は `/#/…` で開く（UX-24。ADR 0036）。
 * 進行中のゲームは保存済みなので、戻る操作をしても「続きから」で戻れる。
 * どの画面にも、ロゴを置いたヘッダー（押すとホーム）を上に出す（UX-09）。
 */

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
  const [location] = useAppLocation();
  useEffect(() => {
    syncHead(location);
    trackScreen(location);
    appUpdates.screen(location);
  }, [location]);
  return (
    <Router hook={useAppLocation}>
      <AppHeader />
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/solo/new" component={SoloSetup} />
        <Route path="/solo/:id" component={SoloPlay} />
        <Route path="/real/new" component={RealSetup} />
        <Route path="/real/:id" component={RealPlay} />
        <Route path="/game/:id/board" component={Board} />
        <Route path="/game/:id/log" component={Log} />
        <Route path="/game/:id/review" component={Review} />
        <Route path="/archive" component={Archive} />
        <Route path="/guide/:tab?" component={Guide} />
        <Route path="/roles" component={Roles} />
        <Route path="/settings" component={Settings} />
        {INFO_PAGES.map((p) => (
          <Route key={p.path} path={p.path}>
            <InfoScreen page={p} />
          </Route>
        ))}
        <Route path="/contact" component={Contact} />
        <Route component={NotFound} />
      </Switch>
    </Router>
  );
}
