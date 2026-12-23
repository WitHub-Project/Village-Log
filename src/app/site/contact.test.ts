import { describe, expect, it } from 'vitest';
import {
  checkContact,
  CONTACT_ENDPOINT,
  CONTACT_KINDS,
  CONTACT_ORIGINS,
  sendContact,
  type ContactInput,
} from './contact';

const input: ContactInput = {
  name: ' むらびと ',
  email: 'mura@example.com',
  kind: '不具合',
  message: '1行目\r\n2行目 ',
};

/** 受付先の代わり。答えを順に返し、送られた中身を残す（本物の受付先へは送らない）。 */
function desk(...answers: unknown[]) {
  const sent: Record<string, string>[] = [];
  const inits: RequestInit[] = [];
  const fetcher = (url: string, init: RequestInit) => {
    expect(url).toBe(CONTACT_ENDPOINT);
    inits.push(init);
    sent.push(Object.fromEntries(init.body as URLSearchParams));
    const a = answers.shift();
    return a instanceof Error ? Promise.reject(a) : Promise.resolve(new Response(JSON.stringify(a)));
  };
  return { sent, inits, fetcher };
}

describe('お問い合わせ（UX-22・ADR 0033）', () => {
  it('入力の誤りを項目ごとに返す', () => {
    expect(checkContact(input)).toEqual({});
    expect(Object.keys(checkContact({ ...input, name: ' ', email: '', message: '\n' }))).toEqual([
      'name',
      'email',
      'message',
    ]);
    expect(checkContact({ ...input, email: 'mura@example' }).email).toContain('形');
    expect(checkContact({ ...input, message: 'あ'.repeat(2001) }).message).toContain('2000文字');
    expect(checkContact({ ...input, message: 'https://a.example '.repeat(4) }).message).toContain('3つ');
    expect(checkContact({ ...input, name: 'https://a.example' }).name).toContain('リンク');
  });

  it('フォームに書いたものだけを、サイト名を付けた種別で送る', async () => {
    const d = desk({ ok: true });
    expect(await sendContact(input, '', d.fetcher)).toBe('sent');
    expect(d.sent).toEqual([
      {
        name: 'むらびと',
        email: 'mura@example.com',
        _gotcha: '',
        topic: 'Village Log：不具合',
        message: '1行目\n2行目',
      },
    ]);
    expect(d.inits[0]).toMatchObject({
      method: 'POST',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    expect(d.inits[0]).not.toHaveProperty('headers');
    expect(CONTACT_ORIGINS).toContain(new URL(CONTACT_ENDPOINT).origin);
  });

  it('受付先が種別を知らないときは、ホームページの種別で送り直し、内容の頭にサイト名を書く', async () => {
    const known = ['プロダクトの不具合・機能要望', 'その他のお問い合わせ'];
    for (const kind of CONTACT_KINDS) {
      const d = desk({ ok: false, error: 'invalid_topic' }, { ok: true });
      expect(await sendContact({ ...input, kind }, '', d.fetcher)).toBe('sent');
      expect(known).toContain(d.sent[1]?.['topic']);
      expect(d.sent[1]?.['message']).toBe(`【Village Log】${kind}\n\n1行目\n2行目`);
    }
  });

  it('受け付けられなかったときは、わけを分けて返す', async () => {
    const send = (...a: unknown[]) => sendContact(input, '', desk(...a).fetcher);
    expect(await send({ ok: false, error: 'too_many_requests' })).toBe('busy');
    expect(await send({ ok: false, error: 'server_error' })).toBe('failed');
    expect(await send('HTML が返った')).toBe('failed');
    expect(await send(new TypeError('Failed to fetch'))).toBe('offline');
  });
});
