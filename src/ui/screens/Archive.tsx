import { useEffect, useState } from 'preact/hooks';
import { Link } from 'wouter-preact';
import { olderGames, PAST_ON_HOME, type HomeGame } from '@app/shell';
import { GameList } from '../components/GameList';
import { Page } from './Page';
import s from './screens.module.css';

/** 過去ログ（UX-29。ADR 0041）。ホームの「過去の対局」に出さない、古い対局を全部並べる。 */
export function Archive() {
  const [games, setGames] = useState<readonly HomeGame[] | 'failed' | undefined>();
  useEffect(() => {
    void olderGames().then(setGames, () => setGames('failed'));
  }, []);
  return (
    <Page title="過去ログ">
      <p class={s['help']}>
        新しい{PAST_ON_HOME}局は、ホームの「過去の対局」にあります。それより前の対局を、ここに並べています。
      </p>
      {games === 'failed' && <p role="alert">対局の記録を読めませんでした。もう一度開いてください。</p>}
      {games !== 'failed' && games?.length === 0 && <p>まだありません。</p>}
      {games !== 'failed' && games && games.length > 0 && <GameList games={games} />}
      <p class={s['help']}>
        終わってから保存期間を過ぎた対局は、自動で消えます。期間は<Link href="/settings">設定</Link>
        の「データ」で変えられます。
      </p>
    </Page>
  );
}
