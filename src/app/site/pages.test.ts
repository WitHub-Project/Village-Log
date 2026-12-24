import { describe, expect, it } from 'vitest';
import { SCREENS } from '../shared/analytics';
import { pageFile, pageUrl, PUBLIC_PAGES, publicPage, routeOf, urlOf } from './pages';

describe('自分の URL を持つページ（UX-24・ADR 0036）', () => {
  it('アドレスから画面の道を読む。前からの # のアドレスも同じ画面を開く', () => {
    const at = (pathname: string, hash = '') => routeOf({ pathname, hash });
    expect(at('/')).toBe('/');
    expect(at('/index.html')).toBe('/');
    expect(at('/guide')).toBe('/guide');
    expect(at('/guide/')).toBe('/guide');
    expect(at('/guide/solo.html')).toBe('/guide/solo');
    expect(at('/', '#/guide')).toBe('/guide');
    expect(at('/', '#/')).toBe('/');
    expect(at('/guide', '#/solo/g1')).toBe('/solo/g1');
    expect(at('/', '#/solo/g1?x=1')).toBe('/solo/g1');
    // ページの中の位置の印は、画面の道ではない
    expect(at('/roles', '#role-seer')).toBe('/roles');
    expect(at('/nowhere')).toBe('/nowhere');
  });

  it('読み物のページだけが自分の URL を持ち、ゲームと設定は # の後ろのまま', () => {
    expect(urlOf('/')).toBe('/');
    expect(urlOf('/guide/real')).toBe('/guide/real');
    for (const path of ['/solo/new', '/solo/g1', '/real/g1', '/game/g1/log', '/settings'])
      expect(urlOf(path)).toBe(`/#${path}`);
  });

  it('題名と説明がそろっていて、同じものがない', () => {
    for (const key of ['path', 'title', 'description'] as const)
      expect(new Set(PUBLIC_PAGES.map((p) => p[key])).size).toBe(PUBLIC_PAGES.length);
    for (const p of PUBLIC_PAGES) {
      expect(p.title).toContain('Village Log');
      expect(p.description).toMatch(/。$/);
      expect(p.description.length).toBeLessThanOrEqual(120);
      if (p.parent) expect(publicPage(p.parent)).toBeDefined();
      // アクセス解析の画面の種類にもある（なければ「そのほか」になる）
      expect(SCREENS.map(([path]) => path as string)).toContain(p.path);
    }
  });

  it('配るファイルと正規の URL', () => {
    expect(PUBLIC_PAGES.map((p) => pageFile(p.path)).slice(0, 3)).toEqual([
      'index.html',
      'guide.html',
      'guide/solo.html',
    ]);
    expect(pageUrl('/roles')).toBe('https://village-log.withub.jp/roles');
  });
});
