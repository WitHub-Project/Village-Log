import type { ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';
import { Link } from 'wouter-preact';
import s from './screens.module.css';

/** 画面の枠（見出しとタイトル、ホームへの道）。 */
export function Page({
  title,
  home = false,
  scene,
  children,
}: {
  readonly title: string;
  readonly home?: boolean;
  /** 見出しの後ろに敷く絵（UX-20）。 */
  readonly scene?: ComponentChildren;
  readonly children?: ComponentChildren;
}) {
  useEffect(() => {
    document.title = home ? 'Village Log' : `${title} | Village Log`;
  }, [title, home]);
  return (
    <main class={scene ? `${s['page']} ${s['pageScene']}` : s['page']}>
      {scene}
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
