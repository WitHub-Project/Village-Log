import { publicPage, routeOf, urlOf } from '@app/site/pages';
import { navigate, useLocationProperty } from 'wouter-preact/use-browser-location';

/**
 * 画面の道とアドレスの対応（UX-24。ADR 0036）。読み物のページは `/guide` のような自分の URL、
 * ゲームと設定の画面は今までどおり `/#/solo/…`。前からの `/#/guide` も同じ画面を開く。
 */
const current = () => routeOf(location);
const go = (to: string, options?: { readonly replace?: boolean; readonly state?: unknown }) =>
  navigate(urlOf(to), options);

type AppLocation = [string, typeof go];
export const useAppLocation = Object.assign(
  (): AppLocation => [useLocationProperty(current, () => '/'), go],
  {
    hrefs: urlOf,
  },
);

/** タブに出す題名。自分の URL を持つページは pages.ts の題名、ほかは画面の見出しから作る。 */
export const documentTitle = (route: string, heading: string): string =>
  publicPage(route)?.title ?? `${heading} | Village Log`;
