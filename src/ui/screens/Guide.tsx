import { useLocation, useParams } from 'wouter-preact';
import { GUIDE_TABS, type GuideBlock, type GuideTab } from '@app/guide-text';
import { Card, LinkButton, Tabs } from '../components';
import { GuidePage } from './GuidePage';
import g from './guide.module.css';
import s from './screens.module.css';

function Block({ block }: { readonly block: GuideBlock }) {
  switch (block.kind) {
    case 'text':
      return <p>{block.text}</p>;
    case 'steps':
      return (
        <ol class={g['steps']}>
          {block.items.map(([title, body]) => (
            <li key={title}>
              <h3>{title}</h3>
              <p>{body}</p>
            </li>
          ))}
        </ol>
      );
    case 'terms':
      return (
        <dl class={g['terms']}>
          {block.items.map(([term, body]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{body}</dd>
            </div>
          ))}
        </dl>
      );
    case 'tips':
      return (
        <ul class={g['tips']}>
          {block.items.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      );
  }
}

function TabBody({ tab }: { readonly tab: GuideTab }) {
  return (
    <div class={g['stack']}>
      {tab.cards.map((c) => (
        <Card key={c.title} title={c.title}>
          {c.blocks.map((b, i) => (
            <Block key={i} block={b} />
          ))}
        </Card>
      ))}
      {tab.note &&
        (tab.note.notice ? (
          <p class={s['notice']} role="note">
            {tab.note.text}
          </p>
        ) : (
          <p class={s['help']}>{tab.note.text}</p>
        ))}
      <LinkButton href={tab.next.href}>{tab.next.label}</LinkButton>
    </div>
  );
}

/**
 * 遊び方（UX-21。ADR 0032）。人狼のルールと、このサイトの2つの遊び方。文は app/guide-text.ts。
 * タブごとに自分の URL を持つ（UX-24。ADR 0036）。切り替えても履歴は増やさず、戻ると前の画面へ戻る。
 */
export function Guide() {
  const { tab } = useParams<{ readonly tab?: string }>();
  const [, navigate] = useLocation();
  const selected = GUIDE_TABS.find((t) => t.id === tab)?.id ?? 'rules';
  return (
    <GuidePage title="遊び方" tab="guide">
      <div class={g['guideTabs']}>
        <Tabs
          label="遊び方の種類"
          selected={selected}
          onSelect={(id) =>
            navigate(GUIDE_TABS.find((t) => t.id === id)?.path ?? '/guide', { replace: true })
          }
          items={GUIDE_TABS.map((t) => ({ id: t.id, label: t.label, content: <TabBody tab={t} /> }))}
        />
      </div>
    </GuidePage>
  );
}
