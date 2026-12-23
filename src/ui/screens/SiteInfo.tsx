import type { ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';
import { Link } from 'wouter-preact';
import { Card } from '../components';
import { Page } from './Page';
import { INFO_DATE, SITE_LINKS, type InfoLink, type InfoPage, type InfoSection } from './site-text';
import s from './screens.module.css';
import i from './site.module.css';

export { INFO_PAGES } from './site-text';

/** アプリの中の道はそのまま移り、外のページと配っているファイルは別のタブで開く。 */
function InfoAnchor({ href, children }: { readonly href: string; readonly children: ComponentChildren }) {
  if (href.startsWith('/') && !href.endsWith('.txt'))
    return (
      <Link href={href} class={s['link']}>
        {children}
      </Link>
    );
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" class={s['link']}>
      {children}
    </a>
  );
}

/** サイトの情報のページへのリンク（ホームの下・設定・それぞれのページの下）。 */
export function SiteLinks({ here }: { readonly here?: string }) {
  return (
    <nav aria-label="このサイトの情報">
      <ul class={i['links']}>
        {SITE_LINKS.map((l) => (
          <li key={l.href}>
            <Link href={l.href} {...(l.href === here ? { 'aria-current': 'page' as const } : {})}>
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** ホームの下のほうから開いても、ページの先頭から読めるようにする。 */
export function useTopOnOpen() {
  useEffect(() => window.scrollTo(0, 0), []);
}

function Links({ links }: { readonly links: readonly InfoLink[] }) {
  return (
    <ul class={i['refs']}>
      {links.map((l) => (
        <li key={l.href}>
          <InfoAnchor href={l.href}>{l.label}</InfoAnchor>
        </li>
      ))}
    </ul>
  );
}

function Section({ section }: { readonly section: InfoSection }) {
  const { heading, paras = [], list, rows, after = [], links } = section;
  return (
    <Card title={heading}>
      <div class={i['text']}>
        {paras.map((p) => (
          <p key={p}>{p}</p>
        ))}
        {list && (
          <ul>
            {list.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        )}
        {rows && (
          <dl>
            {rows.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        )}
        {after.map((p) => (
          <p key={p}>{p}</p>
        ))}
        {links && <Links links={links} />}
      </div>
    </Card>
  );
}

/** サイトの情報のページ（UX-22。ADR 0033）。文は site-text.ts。 */
export function InfoScreen({ page }: { readonly page: InfoPage }) {
  useTopOnOpen();
  return (
    <Page title={page.title}>
      <p class={i['lead']}>{page.lead}</p>
      {page.sections.map((x) => (
        <Section key={x.heading} section={x} />
      ))}
      <p class={i['date']}>{page.revised ? `${INFO_DATE}／${page.revised}` : INFO_DATE}</p>
      <SiteLinks here={page.path} />
    </Page>
  );
}
