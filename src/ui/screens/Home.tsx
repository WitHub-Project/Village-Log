import { useEffect, useRef, useState } from 'preact/hooks';
import { Link } from 'wouter-preact';
import { FAIR_PLAY_NOTICE } from '@app/guide-text';
import { CATCH, INTRO, SETTINGS_TIPS } from '@app/site/intro';
import { gamePath, homeState, type HomeState } from '@app/shell';
import { Avatar } from '../components';
import { GameList } from '../components/GameList';
import { HomeTabs, TO_PAST } from '../components/HomeTabs';
import { Icon } from '../components/Icon';
import { VillageScene } from '../components/Scene';
import { documentTitle } from '../location';
import { SiteLinks } from './SiteInfo';
import h from './home.module.css';
import s from './screens.module.css';

/** プライバシーの説明（仕様 10）。 */
export const PRIVACY_NOTICE =
  '音声・発言のログ・推理の結果は、この端末の中だけで扱い、外へ送りません。利用状況を知るため、どの画面が開かれたかだけを Google アナリティクスで数えています（設定で止められます）。';

/** 案内の「設定を開く」から設定を開いたときの印（履歴の状態に入れる。UX-30）。 */
export const TO_VOICE = 'voice';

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
    document.title = documentTitle('/', 'ホーム');
    void homeState().then(setState, () => setState({ past: [], older: 0 }));
  }, []);
  const toPast = () => {
    past.current?.scrollIntoView({ block: 'start' });
    past.current?.focus({ preventScroll: true });
  };
  // ほかの画面の「記録」から来たときは、一覧がそろってから過去の対局まで送る（1回だけ）
  useEffect(() => {
    if (!state || (history.state as { to?: string } | null)?.to !== TO_PAST) return;
    history.replaceState(null, '');
    toPast();
  }, [state]);
  const next = state?.continuable;
  return (
    <>
      <main data-hero>
        <h1 class={s['visuallyHidden']}>Village Log</h1>
        <div class={h['hero']}>
          <VillageScene time="night" class={h['scene']} />
          <p class={h['lead']}>
            {CATCH[0]}
            <br />
            {CATCH[1]}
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
          <section aria-labelledby="settings-tips" class={h['tips']}>
            <details>
              <summary>
                <h2 id="settings-tips">{SETTINGS_TIPS.heading}</h2>
              </summary>
              <div class={h['tipsBody']}>
                <p>{SETTINGS_TIPS.lead}</p>
                <ol>
                  {SETTINGS_TIPS.steps.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ol>
                {SETTINGS_TIPS.notes.map((t) => (
                  <p key={t} class={s['help']}>
                    {t}
                  </p>
                ))}
                <Link href={SETTINGS_TIPS.link.href} state={{ to: TO_VOICE }} class={s['link']}>
                  {SETTINGS_TIPS.link.label}
                </Link>
              </div>
            </details>
          </section>
          <section ref={past} aria-labelledby="past-games" class={h['past']} tabIndex={-1}>
            <h2 id="past-games">過去の対局</h2>
            {state && state.past.length === 0 && <p class={s['help']}>まだありません。</p>}
            {state && state.past.length > 0 && <GameList games={state.past} />}
            {state && state.older > 0 && (
              <Link href="/archive" class={h['toArchive']}>
                <span>
                  過去ログを見る<small>これより前の{state.older}局</small>
                </span>
                <Icon name="next" />
              </Link>
            )}
          </section>
          <section aria-labelledby="intro" class={h['intro']}>
            <h2 id="intro">{INTRO.heading}</h2>
            <p>{INTRO.lead}</p>
            <ul>
              {INTRO.points.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <ul class={h['introLinks']}>
              {INTRO.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href}>{l.label}</Link>
                </li>
              ))}
            </ul>
          </section>
          <p class={s['notice']} role="note">
            {FAIR_PLAY_NOTICE}
          </p>
          <p class={s['help']}>{PRIVACY_NOTICE}</p>
          <SiteLinks />
        </div>
      </main>
      <HomeTabs current="home" onPast={toPast} />
    </>
  );
}
