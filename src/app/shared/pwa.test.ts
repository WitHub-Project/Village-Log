import { describe, expect, it, vi } from 'vitest';
import { AppUpdates, cleanAddress } from './pwa';
import { ASK_UPDATES, SWITCH_NOW } from './pwa-messages';

class Target extends EventTarget {
  state = 'installing';
}

function setup(opts: { waiting?: boolean; controlled?: boolean } = {}) {
  const worker = { postMessage: vi.fn() };
  const reg = Object.assign(new EventTarget(), {
    waiting: opts.waiting ? worker : null,
    installing: null as Target | null,
    update: vi.fn(() => Promise.resolve()),
  });
  const sw = Object.assign(new EventTarget(), {
    controller: (opts.controlled ?? true) ? {} : null,
    startMessages: vi.fn(),
    register: () => Promise.resolve(reg),
  });
  const reload = vi.fn();
  const updates = new AppUpdates({ sw: sw as unknown as ServiceWorkerContainer, reload });
  /** 新しい版が見つかり、取り終わって待つ。 */
  const arrive = () => {
    const next = new Target();
    reg.installing = next;
    reg.dispatchEvent(new Event('updatefound'));
    reg.waiting = worker;
    next.state = 'installed';
    next.dispatchEvent(new Event('statechange'));
  };
  const changed = () => sw.dispatchEvent(new Event('controllerchange'));
  return { updates, sw, reg, worker, reload, arrive, changed };
}

describe('AppUpdates（UX-33）', () => {
  it('開いたときに新しい版が待っていれば、切り替えて1回だけ開き直す', async () => {
    const t = setup({ waiting: true });
    t.updates.screen('/real/abc');
    await t.updates.start();
    expect(t.worker.postMessage).toHaveBeenCalledWith(SWITCH_NOW);
    t.changed();
    t.changed();
    expect(t.reload).toHaveBeenCalledTimes(1);
  });
  it('対局中に届いた版は、ホームに戻るまで切り替えない', async () => {
    const t = setup();
    t.updates.screen('/solo/abc');
    await t.updates.start();
    t.arrive();
    t.updates.screen('/game/abc/board');
    expect(t.worker.postMessage).not.toHaveBeenCalled();
    t.updates.screen('/');
    expect(t.worker.postMessage).toHaveBeenCalledWith(SWITCH_NOW);
  });
  it('ホームにいるときに届いた版は、すぐ切り替える', async () => {
    const t = setup();
    t.updates.screen('/');
    await t.updates.start();
    t.arrive();
    expect(t.worker.postMessage).toHaveBeenCalledWith(SWITCH_NOW);
  });
  it('初めて入ったときに受け持たれても、開き直さない', async () => {
    const t = setup({ controlled: false });
    await t.updates.start();
    t.changed();
    expect(t.reload).not.toHaveBeenCalled();
  });
  it('自分で切り替える版だと答え、頼まれたら新しい版を確かめる', async () => {
    const t = setup();
    await t.updates.start();
    const port = { postMessage: vi.fn() };
    const e = Object.assign(new Event('message'), { data: ASK_UPDATES, ports: [port] });
    t.sw.dispatchEvent(e);
    expect(port.postMessage).toHaveBeenCalledWith(true);
    await t.updates.check();
    expect(t.reg.update).toHaveBeenCalled();
  });
});

describe('cleanAddress', () => {
  it('印だけを消し、ほかは残す', () => {
    const replaceState = vi.fn();
    const hist = { state: null, replaceState } as unknown as History;
    cleanAddress({ href: 'https://a.test/?updated=1&x=2#/real/abc' } as Location, hist);
    expect(replaceState).toHaveBeenCalledWith(null, '', '/?x=2#/real/abc');
    replaceState.mockClear();
    cleanAddress({ href: 'https://a.test/#/real/abc' } as Location, hist);
    expect(replaceState).not.toHaveBeenCalled();
  });
});
