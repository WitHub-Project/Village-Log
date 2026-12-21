import { describe, expect, it } from 'vitest';
import { buildPageView, screenOf, SCREENS } from './analytics';

const base = { clientId: 'c-1', sessionId: '1700000000', firstVisit: false, sessionStart: false };

describe('アクセス解析（ADR-0015）', () => {
  it('ゲームの ID を落として、画面の型だけにする', () => {
    expect(screenOf('/solo/abc-123')).toEqual({ path: '/solo/:id', title: 'ソロのプレイ' });
    expect(screenOf('/solo/new').path).toBe('/solo/new');
    expect(screenOf('/game/abc-123/review?x=1').path).toBe('/game/:id/review');
    expect(screenOf('/').path).toBe('/');
    expect(screenOf('').path).toBe('/');
    for (const [path] of SCREENS) expect(screenOf(path).path).toBe(path);
  });

  it('知らない場所は、中身を送らず「そのほか」にする', () => {
    expect(screenOf('/人狼は/太郎')).toEqual({ path: '/other', title: 'そのほか' });
  });

  it('送るのは、画面の型と題名・番号・決まった印だけ', () => {
    const u = new URL(buildPageView({ ...screenOf('/real/secret-id'), ...base }));
    expect(u.origin + u.pathname).toBe('https://www.google-analytics.com/g/collect');
    expect(Object.fromEntries(u.searchParams)).toEqual({
      v: '2',
      tid: 'G-3JG9B544CF',
      cid: 'c-1',
      sid: '1700000000',
      sct: '1',
      seg: '1',
      en: 'page_view',
      _et: '1',
      dl: 'https://village-log.withub.jp/real/:id',
      dt: 'リアルのプレイ',
      npa: '1',
    });
  });

  it('初めてのときだけ、first_visit と session_start の印を付ける', () => {
    const p = new URL(buildPageView({ ...screenOf('/'), ...base, firstVisit: true, sessionStart: true }))
      .searchParams;
    expect([p.get('_fv'), p.get('_ss'), p.get('_nsi'), p.get('seg')]).toEqual(['1', '1', '1', '0']);
  });
});
