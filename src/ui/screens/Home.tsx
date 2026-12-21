import { useEffect, useState } from 'preact/hooks';
import { Link } from 'wouter-preact';
import { gamePath, homeState, type HomeState } from '@app/shell';
import { Card } from '../components';
import { Page } from './Page';
import s from './screens.module.css';

/** 役職ガイドの記事（攻略サイト。仮の道。記事ができたら差し替える）。 */
export const ROLE_GUIDE_URL = 'https://withub.jp/';

/** ツールを禁止する卓では使わない旨（仕様 2.1。起動画面と設定に出す）。 */
export const FAIR_PLAY_NOTICE = '大会や、ツールの使用を禁止している卓では使わないでください。';

/** プライバシーの説明（仕様 10）。 */
export const PRIVACY_NOTICE =
  '音声・発言のログ・推理の結果は、この端末の中だけで扱い、外へ送りません。利用状況を知るため、どの画面が開かれたかだけを Google アナリティクスで数えています（設定で止められます）。';

/** ホーム（UI-03。仕様 8、F-03）。 */
export function Home() {
  const [state, setState] = useState<HomeState | undefined>();
  useEffect(() => {
    void homeState().then(setState, () => setState({ past: [] }));
  }, []);
  return (
    <Page title="Village Log" home>
      <p class={s['tagline']}>WEREWOLF GAME STRATEGY</p>
      <nav aria-label="はじめる" class={s['entries']}>
        <Link href="/solo/new" class={s['entry']}>
          <strong>一人で遊ぶ</strong>
          <span>CPU と人狼を遊ぶ（練習と対戦）</span>
        </Link>
        <Link href="/real/new" class={s['entry']}>
          <strong>リアルで使う</strong>
          <span>実際の人狼で、発言の記録と推理を手伝う</span>
        </Link>
      </nav>
      {state?.continuable && (
        <Card title="続きから">
          <Link href={gamePath(state.continuable)} class={s['link']}>
            {state.continuable.pillar === 'solo' ? 'ソロ' : 'リアル'}の対局を続ける
          </Link>
        </Card>
      )}
      <Card title="過去の対局">
        {state && state.past.length === 0 && <p>まだありません。</p>}
        {state && state.past.length > 0 && (
          <ul class={s['list']}>
            {state.past.map((g) => (
              <li key={g.id}>
                <Link href={`/game/${encodeURIComponent(g.id)}/review`} class={s['link']}>
                  {new Date(g.startedAt).toLocaleString('ja-JP')}・{g.pillar === 'solo' ? 'ソロ' : 'リアル'}
                  {g.winner ? `・${g.winner === 'village' ? '村人陣営' : '人狼陣営'}の勝ち` : ''}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="役職ガイド">
        <p>
          各役職の動き方は、攻略サイトの記事で読めます。
          <br />
          <a href={ROLE_GUIDE_URL} target="_blank" rel="noopener noreferrer" class={s['link']}>
            役職ガイドを開く（外部サイト）
          </a>
        </p>
      </Card>
      <p class={s['notice']} role="note">
        {FAIR_PLAY_NOTICE}
      </p>
      <p class={s['help']}>{PRIVACY_NOTICE}</p>
      <nav aria-label="そのほか">
        <Link href="/settings" class={s['link']}>
          設定
        </Link>
      </nav>
    </Page>
  );
}
