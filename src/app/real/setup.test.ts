import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { RegulationsContent } from '@domain/content';
import { roleCounts } from '@domain/types';
import { MANUAL, prepareRealGame, realOptions, regulationOf, resizeSeats, type RealChoice } from './setup';

const regs = JSON.parse(
  readFileSync(new URL('../../../content/regulations.v1.json', import.meta.url), 'utf8'),
) as RegulationsContent;
const opts = realOptions(regs);
const NAMES = ['たく', 'あや', 'けん', 'みお', 'りく', 'ゆい', 'そう', 'はる', 'なな'];
const base = (patch: Partial<RealChoice> = {}): RealChoice => ({
  ...opts.defaults,
  seats: NAMES.map((name) => ({ name })),
  yourRole: 'villager',
  ...patch,
});

describe('リアルの村の設定（REAL-03）', () => {
  it('初期値は9人村・支援モード・円卓で、15人村も選べる', () => {
    expect(opts.defaults).toMatchObject({ regulationId: 'v9', mode: 'assist', tableShape: 'round' });
    expect(opts.defaults.seats).toHaveLength(9);
    expect(opts.presets.some((p) => p.id === 'v15')).toBe(true);
  });

  it('支援モードは席1があなたで、役職と人狼の仲間を知識にする', () => {
    const r = prepareRealGame(base({ yourRole: 'werewolf', mates: [3] }), opts);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.game.you).toBe('p1');
    expect(r.game.players.map((p) => p.seat)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(r.game.knowledge).toEqual({ self: 'p1', role: 'werewolf', wolfMates: ['p4'], privateResults: [] });
    expect(prepareRealGame(base({ yourRole: 'werewolf', mates: [] }), opts)).toEqual({
      ok: false,
      errors: ['人狼の仲間を1人選んでください'],
    });
    expect(prepareRealGame(base({ yourRole: 'werewolf', mates: [0] }), opts).ok).toBe(false);
  });

  it('記録係モードはあなたを席に置かず、役職を聞かない', () => {
    const { yourRole: _r, ...rest } = base();
    const r = prepareRealGame({ ...rest, mode: 'recorder' }, opts);
    expect(r.ok && r.game.you).toBeUndefined();
    expect(r.ok && r.game.knowledge).toEqual({ privateResults: [] });
  });

  it('名前の空き・重なり・席の数・役職を確かめる', () => {
    const seats = NAMES.map((name) => ({ name }));
    seats[2] = { name: ' ' };
    seats[5] = { name: 'たく' };
    const { yourRole: _r, ...noRole } = base({ seats });
    const r = prepareRealGame(noRole, opts);
    expect(r.ok === false && r.errors).toEqual([
      '席3の名前を入れてください',
      '名前が重なっています: たく',
      'あなたの役職を選んでください',
    ]);
    expect(prepareRealGame(base({ seats: seats.slice(0, 8) }), opts).ok).toBe(false);
    expect(
      prepareRealGame(
        base({
          regulationId: 'v5',
          seats: resizeSeats(
            NAMES.map((name) => ({ name })),
            5,
          ),
          yourRole: 'knight',
        }),
        opts,
      ),
    ).toEqual({
      ok: false,
      errors: ['あなたの役職がこの構成にありません'],
    });
  });

  it('ルール（初日占い・初日襲撃・連続ガード）と手動の構成', () => {
    const reg = regulationOf(
      base({ consecutiveGuard: true, firstNightAttack: true, firstNightSeer: 'free' }),
      opts,
    )!;
    expect(reg).toMatchObject({ consecutiveGuard: true, firstNightAttack: true, firstNightSeer: 'free' });
    const manual = regulationOf(
      base({ regulationId: MANUAL, roles: roleCounts({ villager: 4, werewolf: 1 }) }),
      opts,
    )!;
    expect(manual).toMatchObject({ id: MANUAL, name: '5人村（手動）', firstNightSeer: 'none' });
    expect(resizeSeats([{ name: 'a' }], 3)).toEqual([{ name: 'a' }, { name: '' }, { name: '' }]);
  });
});
