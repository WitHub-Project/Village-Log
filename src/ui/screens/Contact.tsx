import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { Link } from 'wouter-preact';
import {
  checkContact,
  CONTACT_KINDS,
  CONTACT_MAX,
  sendContact,
  type ContactErrors,
  type ContactField,
  type ContactInput,
  type ContactKind,
  type ContactResult,
} from '@app/site/contact';
import { Button, Card } from '../components';
import { Page } from './Page';
import { SiteLinks, useTopOnOpen } from './SiteInfo';
import s from './screens.module.css';
import i from './site.module.css';

const EMPTY: ContactInput = { name: '', email: '', kind: CONTACT_KINDS[0]!, message: '' };
const FIELDS: readonly ContactField[] = ['name', 'email', 'message'];

const RESULT: Record<ContactResult, string> = {
  sent: 'お問い合わせを受け付けました。内容を確認し、必要に応じてご連絡します。',
  busy: 'いまは受け付けが混み合っています。1時間ほどおいて、もう一度お試しください。書いた内容は残っています。',
  offline:
    '受付先と通信できませんでした。通信の状態を確かめて、もう一度お試しください。書いた内容は残っています。',
  failed: '送信できませんでした。時間をおいて、もう一度お試しください。書いた内容は残っています。',
};

function Field({
  id,
  label,
  error,
  children,
}: {
  readonly id: ContactField;
  readonly label: string;
  readonly error: string | undefined;
  readonly children: ComponentChildren;
}) {
  return (
    <div class={s['field']}>
      <label for={`contact-${id}`}>
        {label}
        <span class={i['required']}>必須</span>
      </label>
      {children}
      {error && (
        <p id={`contact-${id}-error`} class={i['error']}>
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * お問い合わせ（UX-22。ADR 0033）。書いた内容はこの画面の中だけに持ち、端末に保存しない。
 * 「送信する」を押したときだけ、受付先（Wit-Hub と共用）へ送る。
 */
export function Contact() {
  useTopOnOpen();
  const [input, setInput] = useState(EMPTY);
  const [errors, setErrors] = useState<ContactErrors>({});
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<ContactResult | undefined>();
  const honeypot = useRef<HTMLInputElement>(null);

  const change = (patch: Partial<ContactInput>) => {
    const next = { ...input, ...patch };
    setInput(next);
    setResult(undefined);
    // 出している誤りは、直ったら消す（書いている途中に新しい誤りは出さない）
    const now = checkContact(next);
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => now[k as ContactField])));
  };
  const submit = (e: Event) => {
    e.preventDefault();
    if (sending) return;
    const found = checkContact(input);
    setErrors(found);
    setResult(undefined);
    const first = FIELDS.find((f) => found[f]);
    if (first) {
      document.getElementById(`contact-${first}`)?.focus();
      return;
    }
    setSending(true);
    void sendContact(input, honeypot.current?.value ?? '').then((r) => {
      setSending(false);
      setResult(r);
      if (r === 'sent') setInput(EMPTY);
    });
  };
  const control = (f: ContactField) => ({
    id: `contact-${f}`,
    value: input[f],
    'aria-required': true,
    'aria-invalid': Boolean(errors[f]),
    ...(errors[f] ? { 'aria-describedby': `contact-${f}-error` } : {}),
    onInput: (e: { readonly currentTarget: HTMLInputElement | HTMLTextAreaElement }) =>
      change({ [f]: e.currentTarget.value }),
  });
  const rest = CONTACT_MAX.message - input.message.length;

  return (
    <Page title="お問い合わせ">
      <p class={i['lead']}>不具合のご報告、ご要望、使い方のご質問などを受け付けています。</p>
      <Card title="送る前に">
        <div class={i['text']}>
          <ul>
            <li>
              内容を確認し、必要に応じて、書いていただいたメールアドレスへご返信します。お時間をいただくことがあります。
            </li>
            <li>一緒に遊んだ人の名前など、ほかの人の情報は書かないでください。</li>
            <li>対局の記録や設定は、自動では付きません。</li>
            <li>
              いただいた情報は、<Link href="/privacy">プライバシーポリシー</Link>
              のとおりに取り扱います。
            </li>
          </ul>
        </div>
      </Card>
      <Card title="お問い合わせフォーム">
        <form class={i['form']} noValidate onSubmit={submit} aria-busy={sending}>
          <Field id="name" label="お名前（ニックネーム可）" error={errors.name}>
            <input {...control('name')} type="text" autocomplete="name" maxLength={CONTACT_MAX.name} />
          </Field>
          <Field id="email" label="メールアドレス" error={errors.email}>
            <input
              {...control('email')}
              type="email"
              autocomplete="email"
              placeholder="name@example.com"
              maxLength={CONTACT_MAX.email}
            />
          </Field>
          <label class={s['field']}>
            お問い合わせの種類
            <select
              value={input.kind}
              onChange={(e) => change({ kind: e.currentTarget.value as ContactKind })}
            >
              {CONTACT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </label>
          <Field id="message" label="内容" error={errors.message}>
            <textarea {...control('message')} rows={7} />
            <p class={rest < 0 ? i['error'] : i['rest']}>
              {rest < 0 ? `${-rest}文字オーバーしています` : `あと${rest}文字`}
            </p>
          </Field>
          {/* いたずら対策（人には見えない欄。受付先は、ここが埋まった送信を記録しない） */}
          <div hidden aria-hidden="true">
            <label>
              この欄は空のままにしてください
              <input ref={honeypot} type="text" name="_gotcha" tabIndex={-1} autocomplete="off" />
            </label>
          </div>
          <Button type="submit" variant="primary" disabled={sending}>
            {sending ? '送信しています…' : '送信する'}
          </Button>
        </form>
        <div role="status">
          {result && <p class={result === 'sent' ? i['sent'] : i['failed']}>{RESULT[result]}</p>}
        </div>
      </Card>
      <SiteLinks here="/contact" />
    </Page>
  );
}
