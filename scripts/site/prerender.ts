/**
 * ビルドした dist に、本文入りのページと sitemap.xml を書く（UX-24。ADR 0036）。
 * vite build の途中（Service Worker の一覧を作る前）に scripts/vite/static-pages.ts が呼ぶ。
 *
 *   tsx scripts/site/prerender.ts dist
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pageFile, PUBLIC_PAGES } from '@app/site/pages';
import { pageHtml, sitemap } from './html';

const dist = resolve(process.argv[2] ?? 'dist');
const template = readFileSync(join(dist, 'index.html'), 'utf8');
for (const page of PUBLIC_PAGES) {
  const file = join(dist, pageFile(page.path));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, pageHtml(template, page));
}
writeFileSync(join(dist, 'sitemap.xml'), sitemap());
console.info(`本文入りのページを${PUBLIC_PAGES.length}つと sitemap.xml を書いた`);
