import { pageUrl, publicPage } from './pages';

/**
 * 画面を移ったときに、説明と正規の URL（canonical）を今のページに合わせる（UX-24。ADR 0036）。
 * 自分の URL を持たない画面（ゲーム・設定）は、ホームのものにする。題名は各画面が付ける。
 * 前からの `/#/guide` のようなアドレスは、新しい URL に書き換える（履歴は増やさない）。
 */
export function syncHead(route: string): void {
  const page = publicPage(route);
  if (page && location.hash.startsWith('#/')) history.replaceState(history.state, '', page.path);
  const shown = page ?? publicPage('/');
  if (!shown) return;
  document.querySelector('link[rel="canonical"]')?.setAttribute('href', pageUrl(shown.path));
  document.querySelector('meta[name="description"]')?.setAttribute('content', shown.description);
}
