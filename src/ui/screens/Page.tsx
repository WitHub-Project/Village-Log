import type { ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';
import { Link } from 'wouter-preact';
import s from './screens.module.css';

/** 画面の枠（見出しとタイトル、ホームへの道）。 */
export function Page({
  title,
  home = false,
  children,
}: {
  readonly title: string;
  readonly home?: boolean;
  readonly children?: ComponentChildren;
}) {
  useEffect(() => {
    document.title = home ? 'Village Log' : `${title} | Village Log`;
  }, [title, home]);
  return (
    <main class={s['page']}>
      <h1 class={s['title']}>{title}</h1>
      {children}
      {!home && (
        <nav aria-label="戻る">
          <Link href="/" class={s['link']}>
            ホームへ
          </Link>
        </nav>
      )}
    </main>
  );
}
