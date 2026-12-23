import type { ComponentChildren } from 'preact';
import { useLayoutEffect } from 'preact/hooks';
import { HomeTabs, type HomeTab } from '../components/HomeTabs';
import { Page } from './Page';

/** 読み物の画面の枠（UX-21）。いつも先頭から見せ、下にホームと同じメニューを置く。 */
export function GuidePage({
  title,
  tab,
  children,
}: {
  readonly title: string;
  readonly tab: HomeTab;
  readonly children: ComponentChildren;
}) {
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    return () => window.scrollTo(0, 0);
  }, []);
  return (
    <>
      <Page title={title} back={false}>
        {children}
      </Page>
      <HomeTabs current={tab} />
    </>
  );
}
