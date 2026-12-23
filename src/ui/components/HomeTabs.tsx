import { Link } from 'wouter-preact';
import { Icon } from './Icon';
import h from './hometabs.module.css';

export type HomeTab = 'home' | 'guide' | 'roles';

/** 「記録」を押してホームを開いたときの印（履歴の状態に入れる）。 */
export const TO_PAST = 'past';

/**
 * 下のメニュー（UX-11。UX-21 で「遊び方」と「役職ガイド」を画面にした）。ホーム・遊び方・役職ガイドの下に置く。
 * 「記録」はホームの過去の対局。ホームにいるときはそこまで送り、ほかの画面からはホームを開いて送る。
 */
export function HomeTabs({ current, onPast }: { readonly current: HomeTab; readonly onPast?: () => void }) {
  const here = (tab: HomeTab) => (tab === current ? ({ 'aria-current': 'page' } as const) : {});
  const past = (
    <>
      <Icon name="log" />
      記録
    </>
  );
  return (
    <nav aria-label="メニュー" class={h['tabs']}>
      <Link href="/" {...here('home')}>
        <Icon name="home" />
        ホーム
      </Link>
      {onPast ? (
        <button type="button" onClick={onPast}>
          {past}
        </button>
      ) : (
        <Link href="/" state={{ to: TO_PAST }}>
          {past}
        </Link>
      )}
      <Link href="/guide" {...here('guide')}>
        <Icon name="help" />
        遊び方
      </Link>
      <Link href="/roles" {...here('roles')}>
        <Icon name="book" />
        役職ガイド
      </Link>
      <Link href="/settings">
        <Icon name="settings" />
        設定
      </Link>
    </nav>
  );
}
