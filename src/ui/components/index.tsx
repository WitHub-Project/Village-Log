import type { ButtonHTMLAttributes, ComponentChildren, RefObject } from 'preact';
import { useEffect, useId, useRef } from 'preact/hooks';
import { Link } from 'wouter-preact';
import s from './components.module.css';

/** 画面の部品（UI-01。仕様 8.1）。押せるものは48px以上。色は CSS 変数（global.css）。 */
export type Personality = 'calm' | 'bold' | 'careful' | 'chatty';
export const personalityColor = (p: Personality) => `var(--color-${p})`;

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'class' | 'type' | 'disabled'> & {
  readonly variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  readonly disabled?: boolean;
  readonly type?: 'button' | 'submit';
};

export function Button({ variant = 'secondary', type = 'button', children, ...rest }: ButtonProps) {
  const cls = [s['button'], variant !== 'secondary' ? s[variant] : ''].filter(Boolean).join(' ');
  return (
    <button type={type} class={cls} {...rest}>
      {children}
    </button>
  );
}

/** ボタンの見た目のリンク（画面の切り替えなど。中身は移動なのでリンクのまま）。 */
export function LinkButton({
  href,
  children,
}: {
  readonly href: string;
  readonly children: ComponentChildren;
}) {
  return (
    <Link href={href} class={s['linkButton']}>
      {children}
    </Link>
  );
}

/**
 * プレイ画面・盤面・ログの切り替え（UX-10）。どの画面でも同じボタンの並びにし、
 * hint があれば下に戻り方を書く。
 */
export function ScreenSwitch({
  links,
  hint,
}: {
  readonly links: readonly { readonly href: string; readonly label: string }[];
  readonly hint?: string;
}) {
  return (
    <nav aria-label="画面の切り替え" class={s['screenSwitch']}>
      <div class={s['screenSwitchButtons']}>
        {links.map((l) => (
          <LinkButton key={l.href} href={l.href}>
            {l.label}
          </LinkButton>
        ))}
      </div>
      {hint && <p class={s['screenSwitchHint']}>{hint}</p>}
    </nav>
  );
}

/** アイコンだけのボタン（名前は aria-label で必ず付ける）。 */
export function IconButton({
  label,
  children,
  ...rest
}: Omit<ButtonProps, 'variant' | 'aria-label'> & { readonly label: string }) {
  return (
    <button type="button" class={s['iconButton']} aria-label={label} title={label} {...rest}>
      <span aria-hidden="true">{children}</span>
    </button>
  );
}

export function Card({
  title,
  target,
  children,
}: {
  readonly title?: string;
  /** ほかの画面からここまで送るときの行き先（UX-30）。 */
  readonly target?: RefObject<HTMLElement | null>;
  readonly children: ComponentChildren;
}) {
  const id = useId();
  return (
    <section
      class={s['card']}
      {...(title ? { 'aria-labelledby': id } : {})}
      {...(target ? { ref: target, tabIndex: -1 } : {})}
    >
      {title && (
        <h2 id={id} class={s['cardTitle']}>
          {title}
        </h2>
      )}
      {children}
    </section>
  );
}

export function Tag({
  tone = 'neutral',
  children,
}: {
  readonly tone?: 'neutral' | 'contradiction' | 'advice';
  readonly children: ComponentChildren;
}) {
  return <span class={`${s['tag']} ${s[tone]}`}>{children}</span>;
}

export interface ToastItem {
  readonly id: string;
  readonly text: string;
  readonly tone?: 'neutral' | 'contradiction' | 'advice';
}

/** 通知（同時に最大3件。仕様 8.1）。読み上げは aria-live。 */
export const MAX_TOASTS = 3;
export function ToastRegion({ items }: { readonly items: readonly ToastItem[] }) {
  return (
    <div class={s['toastRegion']} role="status" aria-live="polite">
      {items.slice(-MAX_TOASTS).map((t) => (
        <div key={t.id} class={`${s['toast']} ${t.tone ? s[t.tone] : ''}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

function useModal(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  // 閉じる関数は描くたびに変わるので、参照で持つ（開いている間に効果をやり直さない）
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]',
    );
    (first ?? ref.current)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      before?.focus();
    };
  }, [open]);
  return ref;
}

interface ModalProps {
  readonly open: boolean;
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ComponentChildren;
  readonly actions?: ComponentChildren;
}

export function Dialog({ open, title, onClose, children, actions }: ModalProps) {
  const id = useId();
  const ref = useModal(open, onClose);
  if (!open) return null;
  return (
    <div class={s['backdrop']} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} class={s['dialog']} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1}>
        <h2 id={id} class={s['dialogTitle']}>
          {title}
        </h2>
        {children}
        {actions && <div class={s['actions']}>{actions}</div>}
      </div>
    </div>
  );
}

/** 下から出るシート。 */
export function Sheet({ open, title, onClose, children, actions }: ModalProps) {
  const id = useId();
  const ref = useModal(open, onClose);
  if (!open) return null;
  return (
    <div class={s['sheetBackdrop']} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} class={s['sheet']} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1}>
        <h2 id={id} class={s['dialogTitle']}>
          {title}
        </h2>
        {children}
        {actions && <div class={s['actions']}>{actions}</div>}
      </div>
    </div>
  );
}

export interface TabItem {
  readonly id: string;
  readonly label: string;
  readonly content: ComponentChildren;
}

/** タブ（左右の矢印・Home・End で移る）。 */
export function Tabs({
  items,
  selected,
  onSelect,
  label,
}: {
  readonly items: readonly TabItem[];
  readonly selected: string;
  readonly onSelect: (id: string) => void;
  readonly label: string;
}) {
  const base = useId();
  const onKey = (e: KeyboardEvent) => {
    const i = items.findIndex((t) => t.id === selected);
    const to =
      e.key === 'ArrowRight'
        ? (i + 1) % items.length
        : e.key === 'ArrowLeft'
          ? (i - 1 + items.length) % items.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? items.length - 1
              : -1;
    if (to < 0) return;
    e.preventDefault();
    onSelect(items[to]!.id);
    document.getElementById(`${base}-tab-${items[to]!.id}`)?.focus();
  };
  const current = items.find((t) => t.id === selected);
  return (
    <div>
      <div role="tablist" aria-label={label} class={s['tabList']} onKeyDown={onKey}>
        {items.map((t) => (
          <button
            key={t.id}
            id={`${base}-tab-${t.id}`}
            type="button"
            role="tab"
            class={s['tab']}
            aria-selected={t.id === selected}
            aria-controls={`${base}-panel`}
            tabIndex={t.id === selected ? 0 : -1}
            onClick={() => onSelect(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div
        id={`${base}-panel`}
        role="tabpanel"
        aria-labelledby={`${base}-tab-${selected}`}
        class={s['tabPanel']}
        tabIndex={0}
      >
        {current?.content}
      </div>
    </div>
  );
}

/** 肖像（性格の色の枠）。 */
export function Avatar({
  src,
  name,
  personality,
  size = 48,
}: {
  readonly src: string;
  readonly name: string;
  readonly personality?: Personality | undefined;
  readonly size?: number;
}) {
  return (
    <img
      class={s['avatar']}
      src={src}
      alt={name}
      width={size}
      height={size}
      style={personality ? { '--avatar-color': personalityColor(personality) } : undefined}
    />
  );
}

export interface ChatItem {
  readonly id: string;
  readonly speaker: string;
  readonly text: string;
  /** だれに言ったか（文に名前が出ているときは添えない。UX-15）。 */
  readonly to?: string | undefined;
  readonly personality?: Personality | undefined;
  /** 話した人の肖像（吹き出しのときに左へ添える。UX-11）。 */
  readonly portrait?: string | undefined;
  /** あなたの発言（吹き出しのときは右へずらす）。 */
  readonly you?: boolean;
}

/**
 * チャット（新しい発言を読み上げる。aria-live）。
 * bubbles: 発言ごとに吹き出しの枠に入れ、あなたの発言を右・ほかの人を左にずらす（ソロ。UX-09）。
 */
export function ChatLog({
  items,
  label,
  bubbles = false,
}: {
  readonly items: readonly ChatItem[];
  readonly label: string;
  readonly bubbles?: boolean;
}) {
  const item = (m: ChatItem) =>
    bubbles ? `${s['bubble']}${m.you ? ` ${s['bubbleYou']}` : ''}` : s['chatItem'];
  return (
    <ol
      class={bubbles ? `${s['chat']} ${s['bubbles']}` : s['chat']}
      aria-label={label}
      aria-live="polite"
      aria-relevant="additions"
    >
      {items.map((m) => (
        <li
          key={m.id}
          class={item(m)}
          style={m.personality ? { '--speaker-color': personalityColor(m.personality) } : undefined}
        >
          {bubbles && m.portrait && <Avatar src={m.portrait} name="" personality={m.personality} size={36} />}
          <div class={bubbles ? s['bubbleBody'] : undefined}>
            <div class={s['chatSpeaker']}>
              {m.speaker}
              {m.to && !m.text.includes(m.to.replace(/さん$/, '')) && (
                <span class={s['chatTo']}> {m.to}へ</span>
              )}
            </div>
            <div class={bubbles ? s['bubbleText'] : undefined}>{m.text}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** 横に並べた選択（1つだけ選ぶ。UX-11）。中身はラジオボタンなので、矢印キーでも選べる。 */
export function Segment<T extends string>({
  legend,
  note,
  help,
  name,
  options,
  value,
  onChange,
}: {
  readonly legend: string;
  /** 見出しの右に添える文。 */
  readonly note?: string | undefined;
  /** 選択の下の説明。 */
  readonly help?: string | undefined;
  readonly name: string;
  /** 値・名前・見せる文字（名前と違うときだけ）。 */
  readonly options: readonly (readonly [value: T, label: string, shown?: string])[];
  readonly value: string;
  readonly onChange: (value: T) => void;
}) {
  return (
    <fieldset class={s['segment']}>
      <legend>
        <span>{legend}</span>
        {note && <small>{note}</small>}
      </legend>
      <div class={s['segmentRow']}>
        {options.map(([v, label, shown]) => (
          <label key={v}>
            <input
              type="radio"
              name={name}
              checked={value === v}
              onChange={() => onChange(v)}
              {...(shown === undefined ? {} : { 'aria-label': label })}
            />
            <span>{shown ?? label}</span>
          </label>
        ))}
      </div>
      {help && <p>{help}</p>}
    </fieldset>
  );
}
