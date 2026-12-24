import type { ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';
import { Link, useLocation } from 'wouter-preact';
import { documentTitle } from '../location';
import s from './screens.module.css';

/** 画面の枠（見出しとタイトル、ホームへの道）。 */
export function Page({
  title,
  home = false,
  back = !home,
  scene,
  children,
}: {
  readonly title: string;
  readonly home?: boolean;
  /** 下に「ホームへ」を置くか（下のメニューがある画面では置かない。UX-21）。 */
  readonly back?: boolean;
  /** 見出しの後ろに敷く絵（UX-20）。 */
  readonly scene?: ComponentChildren;
  readonly children?: ComponentChildren;
}) {
  const [route] = useLocation();
  useEffect(() => {
    document.title = home ? 'Village Log' : documentTitle(route, title);
  }, [title, home, route]);
  return (
    <main class={scene ? `${s['page']} ${s['pageScene']}` : s['page']}>
      {scene}
      <h1 class={s['title']}>{title}</h1>
      {children}
      {back && (
        <nav aria-label="戻る">
          <Link href="/" class={s['link']}>
            ホームへ
          </Link>
        </nav>
      )}
    </main>
  );
}
