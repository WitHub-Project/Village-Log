import { useEffect, useRef, useState } from 'preact/hooks';
import { Link } from 'wouter-preact';
import { gamePath, homeState, type HomeState } from '@app/shell';
import { Avatar } from '../components';
import { Icon } from '../components/Icon';
import { VillageScene } from '../components/Scene';
import h from './home.module.css';
import s from './screens.module.css';

/** 役職ガイドの記事（攻略サイト。仮の道。記事ができたら差し替える）。 */
export const ROLE_GUIDE_URL = 'https://withub.jp/';

/** ツールを禁止する卓では使わない旨（仕様 2.1。起動画面と設定に出す）。 */
export const FAIR_PLAY_NOTICE = '大会や、ツールの使用を禁止している卓では使わないでください。';

/** プライバシーの説明（仕様 10）。 */
export const PRIVACY_NOTICE =
  '音声・発言のログ・推理の結果は、この端末の中だけで扱い、外へ送りません。利用状況を知るため、どの画面が開かれたかだけを Google アナリティクスで数えています（設定で止められます）。';

/** 「一人で遊ぶ」に添える顔（飾り）。 */
const FACES = [
  ['alice', 'chatty'],
  ['rui', 'bold'],
  ['mio', 'careful'],
  ['haru', 'calm'],
] as const;

/** ホーム（UI-03・UX-11。仕様 8、F-03）。 */
export function Home() {
  const [state, setState] = useState<HomeState | undefined>();
  const past = useRef<HTMLElement>(null);
  useEffect(() => {
    document.title = 'Village Log';
    void homeState().then(setState, () => setState({ past: [] }));
  }, []);
  const next = state?.continuable;
  return (
    <>
      <main data-hero>
        <h1 class={s['visuallyHidden']}>Village Log</h1>
        <div class={h['hero']}>
          <VillageScene time="night" class={h['scene']} />
          <p class={h['lead']}>
            今夜も、
            <br />
            村に人狼がいる
          </p>
        </div>
        <div class={h['body']}>
          {next && (
            <Link href={gamePath(next)} class={h['resume']}>
              <span>
                <small>続きから・{next.regulation}</small>
                <strong>{next.pillar === 'solo' ? 'ソロ' : 'リアル'}の対局を続ける</strong>
              </span>
              <Icon name="next" />
            </Link>
          )}
          <nav aria-label="はじめる" class={h['entries']}>
            <Link href="/solo/new" class={h['entry']}>
              <span>
                <strong>一人で遊ぶ</strong>
                <small>CPU と人狼。練習と対戦</small>
              </span>
              <span class={h['faces']}>
                {FACES.map(([id, personality]) => (
                  <Avatar
                    key={id}
                    src={`/characters/${id}-256.webp`}
                    name=""
                    personality={personality}
                    size={36}
                  />
                ))}
              </span>
            </Link>
            <Link href="/real/new" class={h['entry']}>
              <span>
                <strong>リアルで使う</strong>
                <small>卓での発言を記録して、推理を手伝う</small>
              </span>
              <span class={h['mic']}>
                <Icon name="mic" size={28} />
              </span>
            </Link>
          </nav>
          <section ref={past} aria-labelledby="past-games" class={h['past']} tabIndex={-1}>
            <h2 id="past-games">過去の対局</h2>
            {state && state.past.length === 0 && <p class={s['help']}>まだありません。</p>}
            {state && state.past.length > 0 && (
              <ul>
                {state.past.map((g) => (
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
            )}
          </section>
          <p class={s['notice']} role="note">
            {FAIR_PLAY_NOTICE}
          </p>
          <p class={s['help']}>{PRIVACY_NOTICE}</p>
        </div>
      </main>
      <nav aria-label="メニュー" class={h['tabs']}>
        <Link href="/" aria-current="page">
          <Icon name="home" />
          ホーム
        </Link>
        <button
          type="button"
          onClick={() => {
            past.current?.scrollIntoView({ block: 'start' });
            past.current?.focus({ preventScroll: true });
          }}
        >
          <Icon name="log" />
          記録
        </button>
        <a
          href={ROLE_GUIDE_URL}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="役職ガイドを開く（外部サイト）"
        >
          <Icon name="book" />
          役職ガイド
        </a>
        <Link href="/settings">
          <Icon name="settings" />
          設定
        </Link>
      </nav>
    </>
  );
}
