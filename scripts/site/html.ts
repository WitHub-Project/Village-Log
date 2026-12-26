import { ROLE_ENTRIES, VILLAGES } from '@app/guide';
import { GUIDE_TABS, type GuideBlock } from '@app/guide-text';
import { CATCH, INTRO, SETTINGS_TIPS } from '@app/site/intro';
import { pageUrl, PUBLIC_PAGES, publicPage, SITE_NAME, urlOf, type PublicPage } from '@app/site/pages';
import { INFO_DATE, INFO_PAGES, type InfoSection } from '../../src/ui/screens/site-text';

/**
 * 自分の URL を持つページの、本文入りの HTML を作る（UX-24。ADR 0036）。
 * JavaScript を動かさない読み手（多くの AI のクローラー・リンクの紹介）にも、画面と同じ文が見えるようにする。
 * 文は画面と同じところ（guide.ts・guide-text.ts・site-text.ts・intro.ts）から出し、ここには書き足さない。
 */
export const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const p = (s: string) => `<p>${esc(s)}</p>`;
const ul = (items: readonly string[]) => `<ul>${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
const dl = (rows: readonly (readonly [string, string])[]) =>
  `<dl>${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
const link = (l: { readonly label: string; readonly href: string }) =>
  `<a href="${esc(/^\/(?!.*\.txt$)/.test(l.href) ? urlOf(l.href) : l.href)}">${esc(l.label)}</a>`;
const links = (items: readonly { readonly label: string; readonly href: string }[]) =>
  `<ul>${items.map((l) => `<li>${link(l)}</li>`).join('')}</ul>`;

function block(b: GuideBlock): string {
  switch (b.kind) {
    case 'text':
      return p(b.text);
    case 'steps':
      return `<ol>${b.items.map(([t, d]) => `<li><h3>${esc(t)}</h3>${p(d)}</li>`).join('')}</ol>`;
    case 'terms':
      return dl(b.items);
    case 'tips':
      return ul(b.items);
  }
}

function section(x: InfoSection): string {
  return [
    `<h2>${esc(x.heading)}</h2>`,
    ...(x.paras ?? []).map(p),
    x.list ? ul(x.list) : '',
    x.rows ? dl(x.rows) : '',
    ...(x.after ?? []).map(p),
    x.links ? links(x.links) : '',
  ].join('');
}

function roles(): string {
  const names = (team: string) =>
    ROLE_ENTRIES.filter((e) => e.team === team)
      .map((e) => e.label)
      .join('・');
  const teams = [...new Set(ROLE_ENTRIES.map((e) => e.team))];
  const head = ['人数', ...ROLE_ENTRIES.map((e) => e.label)].map((t) => `<th scope="col">${esc(t)}</th>`);
  const rows = VILLAGES.map(
    (v) =>
      `<tr><th scope="row">${v.players}人</th>${ROLE_ENTRIES.map((e) => `<td>${v.roles[e.role]}</td>`).join('')}</tr>`,
  );
  return [
    p(`役職は${ROLE_ENTRIES.length}つです。${teams.map((t) => `${t}は${names(t)}`).join('、')}です。`),
    ...ROLE_ENTRIES.map((e) =>
      [
        `<section id="role-${e.role}"><h2>${esc(e.label)}</h2>`,
        p(e.team),
        p(e.summary),
        `<h3>できること</h3>${p(e.can)}`,
        `<h3>覚えておくこと</h3>${ul(e.notes)}`,
        `<h3>はじめてのコツ</h3>${p(e.tip)}</section>`,
      ].join(''),
    ),
    `<h2>人数ごとの役職</h2><table><thead><tr>${head.join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`,
  ].join('');
}

/** ページの見出しと本文。 */
function content(page: PublicPage): readonly [h1: string, body: string] {
  if (page.path === '/')
    return [
      SITE_NAME,
      [
        p(CATCH.join('')),
        links([
          { label: '一人で遊ぶ', href: '/solo/new' },
          { label: 'リアルで使う', href: '/real/new' },
        ]),
        `<h2>${esc(SETTINGS_TIPS.heading)}</h2>`,
        p(SETTINGS_TIPS.lead),
        `<ol>${SETTINGS_TIPS.steps.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>`,
        ...SETTINGS_TIPS.notes.map(p),
        links([SETTINGS_TIPS.link]),
        `<h2>${esc(INTRO.heading)}</h2>`,
        p(INTRO.lead),
        ul(INTRO.points),
        links(INTRO.links),
      ].join(''),
    ];
  if (page.path === '/roles') return [page.name, roles()];
  const tab = GUIDE_TABS.find((t) => t.path === page.path);
  if (tab)
    return [
      '遊び方',
      [
        links(GUIDE_TABS.map((t) => ({ label: t.label, href: t.path }))),
        ...tab.cards.map((c) => `<h2>${esc(c.title)}</h2>${c.blocks.map(block).join('')}`),
        tab.note ? p(tab.note.text) : '',
        links([tab.next]),
      ].join(''),
    ];
  const info = INFO_PAGES.find((x) => x.path === page.path);
  if (info)
    return [
      info.title,
      [
        p(info.lead),
        ...info.sections.map(section),
        p(info.revised ? `${INFO_DATE}／${info.revised}` : INFO_DATE),
      ].join(''),
    ];
  // お問い合わせのフォームは、画面のプログラムが出す
  return [page.name, p(page.description)];
}

/** 読み込みの間に入れておく本文。アプリが動けば、すぐに本物の画面に替わる。 */
export function staticBody(page: PublicPage): string {
  const [h1, body] = content(page);
  const nav = links(PUBLIC_PAGES.map((x) => ({ label: x.name, href: x.path })));
  return `<main class="static"><h1>${esc(h1)}</h1>${body}<nav aria-label="ページの一覧">${nav}</nav></main>`;
}

const PUBLISHER = { '@type': 'Organization', name: 'Wit-Hub', url: 'https://withub.jp/' };

/** 構造化データ。ホームはサイトとアプリの紹介、ほかはパンくず。評価や利用者の声は書かない。 */
export function jsonLd(page: PublicPage): object {
  if (page.path === '/')
    return {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebSite',
          name: SITE_NAME,
          url: pageUrl('/'),
          inLanguage: 'ja',
          publisher: PUBLISHER,
        },
        {
          '@type': 'WebApplication',
          name: SITE_NAME,
          url: pageUrl('/'),
          description: INTRO.lead,
          applicationCategory: 'GameApplication',
          operatingSystem: 'Any',
          browserRequirements: 'JavaScript が必要です',
          inLanguage: 'ja',
          isAccessibleForFree: true,
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'JPY' },
          featureList: [...INTRO.points],
          image: OG_IMAGE.url,
          publisher: PUBLISHER,
        },
      ],
    };
  const trail = [publicPage('/'), page.parent ? publicPage(page.parent) : undefined, page].filter(
    (x) => x !== undefined,
  );
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((x, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: x.name,
      item: pageUrl(x.path),
    })),
  };
}

/** リンクを送ったときに出る画像（1200×630。scripts/assets/og.py）。 */
export const OG_IMAGE = {
  url: pageUrl('/brand/og.png'),
  alt: '月夜の村の絵と、Village Log のロゴ。「一人でも、集まっても。人狼ゲームの無料アプリ」',
} as const;

function head(page: PublicPage): string {
  const meta = (attr: 'name' | 'property', key: string, value: string) =>
    `<meta ${attr}="${key}" content="${esc(value)}" />`;
  return [
    meta('name', 'description', page.description),
    `<link rel="canonical" href="${pageUrl(page.path)}" />`,
    meta('name', 'robots', 'max-image-preview:large'),
    meta('property', 'og:type', 'website'),
    meta('property', 'og:site_name', SITE_NAME),
    meta('property', 'og:locale', 'ja_JP'),
    meta('property', 'og:title', page.title),
    meta('property', 'og:description', page.description),
    meta('property', 'og:url', pageUrl(page.path)),
    meta('property', 'og:image', OG_IMAGE.url),
    meta('property', 'og:image:width', '1200'),
    meta('property', 'og:image:height', '630'),
    meta('property', 'og:image:alt', OG_IMAGE.alt),
    meta('name', 'twitter:card', 'summary_large_image'),
    `<script type="application/ld+json">${JSON.stringify(jsonLd(page)).replace(/</g, '\\u003c')}</script>`,
    // アプリがすぐ動くときは、本文を一瞬だけ見せることのないようにする
    '<style>.static{max-width:720px;margin:0 auto;padding:72px 16px 24px;animation:static-in 1ms 1s both}@keyframes static-in{from{visibility:hidden}to{visibility:visible}}</style>',
  ].join('\n    ');
}

/** ビルドした index.html を元に、1ページ分の HTML を作る。 */
export function pageHtml(template: string, page: PublicPage): string {
  const put = (html: string, from: RegExp, to: string) => {
    if (!from.test(html)) throw new Error(`index.html に ${from.source} がない`);
    return html.replace(from, () => to);
  };
  const titled = put(
    template,
    /<title>[^<]*<\/title>/,
    `<title>${esc(page.title)}</title>\n    ${head(page)}`,
  );
  return put(titled, /<div id="app"><\/div>/, `<div id="app">${staticBody(page)}</div>`);
}

export function sitemap(): string {
  const urls = PUBLIC_PAGES.map((x) => `  <url><loc>${pageUrl(x.path)}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}
