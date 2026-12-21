import { describe, expect, it } from 'vitest';
import { mapRotation, orientationRotation, unrotate } from './orientation';

const flat = (alpha: number) => ({ alpha, beta: 2, gamma: -3 });

function fakeWindow() {
  const ls: ((e: Event) => void)[] = [];
  return {
    win: {
      addEventListener: (_t: string, f: (e: Event) => void) => ls.push(f),
      removeEventListener: (_t: string, f: (e: Event) => void) => ls.splice(ls.indexOf(f), 1),
    } as unknown as Pick<Window, 'addEventListener' | 'removeEventListener'>,
    fire: (s: { alpha: number | null; beta: number | null; gamma: number | null }) => {
      for (const f of [...ls]) f(s as unknown as Event);
    },
    count: () => ls.length,
  };
}

describe('方位での座席マップの回転（UX-03）', () => {
  it('水平のときだけ、基準からの方位の差を -180〜180 で返す', () => {
    expect(mapRotation(flat(30), 0)).toBe(30);
    expect(mapRotation(flat(350), 10)).toBe(-20);
    expect(mapRotation(flat(200), 0)).toBe(-160);
    expect(mapRotation({ alpha: 30, beta: 40, gamma: 0 }, 0)).toBeNull();
    expect(mapRotation({ alpha: 30, beta: 0, gamma: -16 }, 0)).toBeNull();
    expect(mapRotation({ alpha: null, beta: 0, gamma: 0 }, 0)).toBeNull();
  });

  it('指の動きを回す前の向きに戻す', () => {
    const r = unrotate(100, 0, 90);
    expect(r.dx).toBeCloseTo(0);
    expect(r.dy).toBeCloseTo(-100);
  });

  it('許可を得たら聞き始め、最初の向きを基準にする。操作中と傾いたときは止める', async () => {
    const w = fakeWindow();
    const o = orientationRotation({
      win: w.win,
      supported: true,
      requestPermission: () => Promise.resolve('granted'),
    });
    expect(o.state.value).toBe('off');
    w.fire(flat(10));
    expect(o.rotation.value).toBe(0);
    expect(await o.enable()).toBe('on');
    w.fire(flat(100));
    w.fire(flat(130));
    expect(o.rotation.value).toBe(30);
    o.hold(true);
    w.fire(flat(160));
    expect(o.rotation.value).toBe(30);
    o.hold(false);
    w.fire({ alpha: 190, beta: 50, gamma: 0 });
    expect(o.rotation.value).toBe(30);
    w.fire(flat(190));
    expect(o.rotation.value).toBe(90);
    o.disable();
    expect(o.rotation.value).toBe(0);
    expect(w.count()).toBe(0);
  });

  it('許可がなければ回さない。センサーのない端末は使えない', async () => {
    const w = fakeWindow();
    const denied = orientationRotation({
      win: w.win,
      supported: true,
      requestPermission: () => Promise.resolve('denied'),
    });
    expect(await denied.enable()).toBe('denied');
    expect(w.count()).toBe(0);
    const none = orientationRotation({ win: w.win, supported: false });
    expect(none.state.value).toBe('unsupported');
    expect(await none.enable()).toBe('unsupported');
  });
});
