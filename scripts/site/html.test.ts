import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ROLE_ENTRIES } from '@app/guide';
import { GUIDE_TABS } from '@app/guide-text';
import { INTRO, SETTINGS_TIPS } from '@app/site/intro';
import { pageUrl, PUBLIC_PAGES, publicPage } from '@app/site/pages';
import { INFO_PAGES } from '../../src/ui/screens/site-text';
import { esc, jsonLd, pageHtml, sitemap } from './html';

const template = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const html = (path: string) => pageHtml(template, publicPage(path)!);

describe('本文入りのページ（UX-24・ADR 0036）', () => {
  it('どのページにも、題名・説明・正規の URL・見出し1つ・全部のページへのリンクがある', () => {
    for (const page of PUBLIC_PAGES) {
      const h = html(page.path);
      expect(h).toContain(`<title>${esc(page.title)}</title>`);
      expect(h).toContain(`<meta name="description" content="${esc(page.description)}" />`);
      expect(h).toContain(`<link rel="canonical" href="${pageUrl(page.path)}" />`);
      expect(h.match(/<h1>/g)).toHaveLength(1);
      expect(h.match(/<title>/g)).toHaveLength(1);
      expect(h).toContain('src="/src/main.tsx"');
      for (const x of PUBLIC_PAGES) expect(h).toContain(`<a href="${x.path}">`);
      expect(h).not.toContain('noindex');
    }
  });

  it('画面と同じ文が、JavaScript なしで読める', () => {
    expect(html('/')).toContain(INTRO.lead);
    for (const t of [SETTINGS_TIPS.lead, ...SETTINGS_TIPS.steps, ...SETTINGS_TIPS.notes])
      expect(html('/')).toContain(esc(t));
    for (const tab of GUIDE_TABS)
      for (const card of tab.cards) expect(html(tab.path)).toContain(`<h2>${esc(card.title)}</h2>`);
    for (const e of ROLE_ENTRIES)
      for (const t of [e.can, e.tip, ...e.notes]) expect(html('/roles')).toContain(esc(t));
    for (const page of INFO_PAGES)
      for (const x of page.sections) expect(html(page.path)).toContain(`<h2>${esc(x.heading)}</h2>`);
    expect(html('/roles')).toContain('<th scope="row">15人</th>');
  });

  it('ゲームと設定の画面へのリンクは、# の後ろの道にする', () => {
    expect(html('/')).toContain('<a href="/#/solo/new">');
    expect(html('/privacy')).toContain('<a href="/#/settings">');
    expect(html('/terms')).toContain('<a href="/THIRD_PARTY_NOTICES.txt">');
  });

  it('構造化データが読め、評価や口コミを書いていない', () => {
    for (const page of PUBLIC_PAGES) {
      const raw = /<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html(page.path))?.[1] ?? '';
      expect(JSON.parse(raw)).toEqual(jsonLd(page));
      expect(raw).not.toMatch(/"(aggregateRating|review)/);
    }
    expect(jsonLd(publicPage('/guide/solo')!)).toMatchObject({
      itemListElement: [{ name: 'ホーム' }, { name: '遊び方' }, { name: '一人で遊ぶ', position: 3 }],
    });
  });

  it('sitemap に全部のページがあり、robots.txt から見つけられる', () => {
    expect([...sitemap().matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1])).toEqual(
      PUBLIC_PAGES.map((p) => pageUrl(p.path)),
    );
    const robots = readFileSync(new URL('../../public/robots.txt', import.meta.url), 'utf8');
    expect(robots).toContain(`Sitemap: ${pageUrl('/sitemap.xml')}`);
    expect(robots).not.toMatch(/^Disallow: ./m);
  });

  it('index.html の形が変わったら止まる', () => {
    expect(() => pageHtml('<html></html>', publicPage('/')!)).toThrow();
  });
});
