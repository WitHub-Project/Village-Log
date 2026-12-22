import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { Link } from 'wouter-preact';
import { Icon, type IconName } from './Icon';
import s from './game.module.css';

/**
 * iPhone の Safari は、ページの下端で跳ね返る（ゴムのように伸びる）と下のアドレスバーを広げ直す。
 * プレイ画面の間だけ、ページ全体の跳ね返りを止める（UX-10・UX-13。バーそのものはブラウザが決める）。
 */
function useNoBottomBounce() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset['noBounce'] = 'true';
    return () => {
      delete root.dataset['noBounce'];
    };
  }, []);
}

/**
 * プレイ画面の枠（UX-11。ADR 0020）。ロゴのヘッダーの下に、画面いっぱい（100dvh）の枠を置く。
 * 開いたらヘッダーの分だけ送っておくので、枠がちょうど画面に収まる。ページの下端が枠の下端なので、
 * iPhone の Safari で下まで送ると、下のバーが縮んだぶんだけ枠が広がる（ADR 0019 の4を引き継ぐ）。
 * 中身が1画面より長いときも、バーが縮んだぶんだけページが長くなるようにする（--bar-slack。ADR 0022）。
 */
export function GameFrame({
  title,
  fit = false,
  children,
}: {
  readonly title: string;
  /** 1画面に収める（中の議論の枠だけが動く）。 */
  readonly fit?: boolean;
  readonly children: ComponentChildren;
}) {
  const ref = useRef<HTMLElement>(null);
  useNoBottomBounce();
  useEffect(() => {
    document.title = `${title} | Village Log`;
    ref.current?.scrollIntoView({ block: 'start' });
    return () => window.scrollTo(0, 0);
  }, [title]);
  return (
    <main ref={ref} class={fit ? `${s['game']} ${s['fit']}` : s['game']} data-game>
      <h1 class={s['hidden']}>{title}</h1>
      {children}
    </main>
  );
}

export interface HeadLink {
  readonly href: string;
  readonly label: string;
  readonly icon: IconName;
}

/** プレイ画面の上の帯: ホームへ・いまの状況・盤面とログへの切り替え。 */
export function GameHead({
  children,
  links,
  end,
}: {
  readonly children: ComponentChildren;
  readonly links: readonly HeadLink[];
  readonly end?: ComponentChildren;
}) {
  return (
    <div class={s['head']}>
      <Link href="/" class={s['headLink']} aria-label="ホームへ">
        <Icon name="back" />
      </Link>
      <section class={s['status']} aria-label="いまの状況">
        {children}
      </section>
      <nav class={s['headLinks']} aria-label="画面の切り替え">
        {links.map((l) => (
          <Link key={l.href} href={l.href} class={s['headLink']}>
            <Icon name={l.icon} size={20} />
            {l.label}
          </Link>
        ))}
      </nav>
      {end}
    </div>
  );
}

/** 帯の右端のボタン（設定など）。 */
export function HeadButton({
  icon,
  children,
  onClick,
}: {
  readonly icon: IconName;
  readonly children: ComponentChildren;
  readonly onClick: () => void;
}) {
  return (
    <button type="button" class={s['headLink']} aria-haspopup="dialog" onClick={onClick}>
      <Icon name={icon} size={20} />
      {children}
    </button>
  );
}

/** ラウンドの進み（点）。数も文字で出す。 */
export function RoundDots({ round, rounds }: { readonly round: number; readonly rounds: number }) {
  return (
    <span class={s['dots']}>
      {Array.from({ length: rounds }, (_, i) => (
        <span key={i} class={i < round ? `${s['dot']} ${s['dotOn']}` : s['dot']} aria-hidden="true" />
      ))}
      <span>
        {round}/{rounds}ラウンド
      </span>
    </span>
  );
}
