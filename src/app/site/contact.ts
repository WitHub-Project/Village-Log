/**
 * お問い合わせの入力の確かめと送信（UX-22。ADR 0033）。
 * - 受付先は Wit-Hub のホームページと共用の Google Apps Script（運営者のスプレッドシートに記録し、メールで知らせる）
 * - 送るのは「送信する」を押したときだけ。中身はフォームに書いたものだけで、端末には保存しない
 * - 対局の記録・設定・ゲームの ID は、引数にも取らない
 */
export const CONTACT_ENDPOINT =
  'https://script.google.com/macros/s/AKfycbwhW6xZYQW321OyLf9C1d32zXPYVwQIzdk0I5Ts4LWzPnurrSius_1HOc4l9sHMqxgr/exec';
/** 受付先と、その返事が来る所（Apps Script は POST のあと googleusercontent へ転送する）。CSP に足す（scripts/vite/headers.ts）。 */
export const CONTACT_ORIGINS = ['https://script.google.com', 'https://script.googleusercontent.com'] as const;

/** どのサイトからのお問い合わせかが分かるように付ける名前。 */
const SITE_LABEL = 'Village Log';

const HUB_PRODUCT = 'プロダクトの不具合・機能要望';
const HUB_OTHER = 'その他のお問い合わせ';
/** お問い合わせの種類と、受付先がまだ Village Log の種別を知らないときに使うホームページの種別。 */
const KINDS = {
  '遊び方・使い方': HUB_OTHER,
  不具合: HUB_PRODUCT,
  要望: HUB_PRODUCT,
  '掲載・取材': HUB_OTHER,
  その他: HUB_OTHER,
} as const;
export type ContactKind = keyof typeof KINDS;
export const CONTACT_KINDS = Object.keys(KINDS) as readonly ContactKind[];

/** 文字数の上限（受付先の上限の中に収める）と、書けるリンクの数（受付先と同じ）。 */
export const CONTACT_MAX = { name: 80, email: 200, message: 2000, links: 3 } as const;

export interface ContactInput {
  readonly name: string;
  readonly email: string;
  readonly kind: ContactKind;
  readonly message: string;
}
export type ContactField = 'name' | 'email' | 'message';
export type ContactErrors = Partial<Record<ContactField, string>>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const links = (text: string) => (text.match(/https?:\/\//gi) ?? []).length;
const tidy = (text: string) => text.replace(/\r\n?/g, '\n').trim();

/** 入力を確かめる。誤りがなければ空。 */
export function checkContact(input: ContactInput): ContactErrors {
  const name = tidy(input.name);
  const email = tidy(input.email);
  const message = tidy(input.message);
  const errors: ContactErrors = {};
  if (!name) errors.name = 'お名前を入力してください（ニックネームで構いません）';
  else if (name.length > CONTACT_MAX.name) errors.name = `お名前は${CONTACT_MAX.name}文字までです`;
  else if (links(name) > 0) errors.name = 'お名前にリンクは書けません';
  if (!email) errors.email = 'メールアドレスを入力してください';
  else if (email.length > CONTACT_MAX.email || !EMAIL.test(email))
    errors.email = 'メールアドレスの形を確かめてください（例: name@example.com）';
  if (!message) errors.message = '内容を入力してください';
  else if (message.length > CONTACT_MAX.message) errors.message = `内容は${CONTACT_MAX.message}文字までです`;
  else if (links(message) > CONTACT_MAX.links)
    errors.message = `内容に書けるリンクは${CONTACT_MAX.links}つまでです`;
  return errors;
}

export type ContactResult = 'sent' | 'busy' | 'offline' | 'failed';
type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/** 受付先へ1回送り、受付先の答え（ok か誤りの名前）を返す。 */
async function post(fields: Record<string, string>, fetcher: Fetcher): Promise<string> {
  // Apps Script はプリフライトに答えられないので、独自のヘッダーを付けずにフォームの形で送る
  const res = await fetcher(CONTACT_ENDPOINT, {
    method: 'POST',
    body: new URLSearchParams(fields),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  // 記録できなくても HTTP 200 が返るので、中身の ok を確かめる
  const data = (await res.json().catch(() => null)) as { ok?: unknown; error?: unknown } | null;
  if (res.ok && data?.ok === true) return 'ok';
  return typeof data?.error === 'string' ? data.error : 'server_error';
}

/**
 * お問い合わせを送る。種別は「Village Log：不具合」の形。受付先がこの種別をまだ知らない（invalid_topic。何も記録されない）ときは、
 * ホームページの種別で送り直し、内容の1行目にサイト名と種類を書く。受付先を更新すれば、送り直しは起きなくなる。
 * honeypot は人には見えない欄の値（埋まっていれば、受付先は記録しない）。
 */
export async function sendContact(
  input: ContactInput,
  honeypot = '',
  fetcher: Fetcher = (url, init) => fetch(url, init),
): Promise<ContactResult> {
  const message = tidy(input.message);
  const common = { name: tidy(input.name), email: tidy(input.email), _gotcha: honeypot };
  try {
    let answer = await post({ ...common, topic: `${SITE_LABEL}：${input.kind}`, message }, fetcher);
    if (answer === 'invalid_topic')
      answer = await post(
        { ...common, topic: KINDS[input.kind], message: `【${SITE_LABEL}】${input.kind}\n\n${message}` },
        fetcher,
      );
    if (answer === 'ok') return 'sent';
    return answer === 'too_many_requests' ? 'busy' : 'failed';
  } catch {
    return 'offline';
  }
}
