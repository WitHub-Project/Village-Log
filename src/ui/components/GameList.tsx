import { Link } from 'wouter-preact';
import type { HomeGame } from '@app/shell';
import l from './gamelist.module.css';

/** 終わった対局の一覧。押すと振り返りを開く（ホームの「過去の対局」と「過去ログ」。UX-29）。 */
export function GameList({ games }: { readonly games: readonly HomeGame[] }) {
  return (
    <ul class={l['list']}>
      {games.map((g) => (
        <li key={g.id}>
          <Link href={`/game/${encodeURIComponent(g.id)}/review`}>
            <span>
              {g.pillar === 'solo' ? 'ソロ' : 'リアル'}・{g.regulation}
              {g.winner && <small>{g.winner === 'village' ? '村人陣営' : '人狼陣営'}の勝ち</small>}
            </span>
            <time dateTime={new Date(g.startedAt).toISOString()}>
              {new Date(g.startedAt).toLocaleDateString('ja-JP')}
            </time>
          </Link>
        </li>
      ))}
    </ul>
  );
}
