import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { RegulationsContent } from '@domain/content';
import { roleCounts } from '@domain/types';
import {
  changeMode,
  clearNames,
  hasNames,
  MANUAL,
  moveSeat,
  numberedSeats,
  prepareRealGame,
  realOptions,
  regulationOf,
  resizeChoice,
  resizeSeats,
  restoreNames,
  type RealChoice,
} from './setup';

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

  it('名前の重なり・席の数・役職を確かめる（空きは番号になる）', () => {
    const seats = NAMES.map((name) => ({ name }));
    seats[2] = { name: ' ' };
    seats[5] = { name: 'たく' };
    const { yourRole: _r, ...noRole } = base({ seats });
    const r = prepareRealGame(noRole, opts);
    expect(r.ok === false && r.errors).toEqual([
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
    expect(resizeSeats([{ name: 'a' }], 3)).toEqual([
      { name: 'a', no: 1 },
      { name: '', no: 2 },
      { name: '', no: 3 },
    ]);
  });
});

describe('名前を書かない席と、席の移動（UX-16）', () => {
  const nos = (c: RealChoice) => numberedSeats(c.seats).map((s) => s.no);
  const five = (patch: Partial<RealChoice> = {}) =>
    base({ regulationId: 'v5', seats: resizeSeats([], 5), ...patch });

  it('書かない席は番号を名前にし、書いた名前と重なれば知らせる', () => {
    const seats = NAMES.map((name, i) => ({ name: i % 2 ? name : ' ' }));
    const r = prepareRealGame(base({ seats }), opts);
    expect(r.ok && r.game.players.map((p) => p.name)).toEqual([
      '1',
      'あや',
      '3',
      'みお',
      '5',
      'ゆい',
      '7',
      'はる',
      '9',
    ]);
    const dup = prepareRealGame(base({ seats: seats.map((s, i) => (i === 1 ? { name: '3' } : s)) }), opts);
    expect(dup).toEqual({ ok: false, errors: ['名前が重なっています: 3'] });
  });

  it('席を動かすと間の人が1つずつずれ、番号と人狼の仲間は人に付いて動く', () => {
    const moved = moveSeat(five({ mates: [1] }), 1, 3);
    expect(nos(moved)).toEqual([1, 3, 4, 2, 5]);
    expect(moved.mates).toEqual([3]);
    const r = prepareRealGame(base({ ...moveSeat(base({ yourRole: 'werewolf', mates: [3] }), 3, 1) }), opts);
    expect(r.ok && r.game.players.slice(0, 3).map((p) => p.name)).toEqual(['たく', 'みお', 'あや']);
    expect(r.ok && r.game.knowledge.wolfMates).toEqual(['p2']);
  });

  it('支援モードではあなたがいつも先頭。あなたを動かすと、あなたから見た並びに回す', () => {
    expect(nos(moveSeat(five(), 0, 2))).toEqual([1, 4, 5, 2, 3]);
    expect(nos(moveSeat(five(), 1, 0))).toEqual([1, 3, 4, 5, 2]);
    const recorder = moveSeat(five({ mode: 'recorder' }), 0, 2);
    expect(nos(recorder)).toEqual([2, 3, 1, 4, 5]);
    expect(nos(changeMode(recorder, 'assist'))).toEqual([1, 4, 5, 2, 3]);
    expect(nos(changeMode(recorder, 'recorder'))).toEqual([2, 3, 1, 4, 5]);
  });

  it('人数を変えても動かした並びは残り、番号は1から続く。番号のない保存には並び順で付ける', () => {
    const moved = moveSeat(five({ mates: [1, 4] }), 1, 4);
    expect(nos(moved)).toEqual([1, 3, 4, 5, 2]);
    expect(moved.mates).toEqual([4, 3]);
    const four = resizeChoice(moved, 4);
    expect(nos(four)).toEqual([1, 3, 4, 2]);
    expect(four.mates).toEqual([3]);
    expect(nos(resizeChoice(four, 6))).toEqual([1, 3, 4, 2, 5, 6]);
    expect(numberedSeats([{ name: 'a' }, { name: 'b', no: 1 }]).map((s) => s.no)).toEqual([1, 2]);
  });
});

describe('名前を全部消す（UX-17）', () => {
  const seats = NAMES.map((name, i) => (i ? { name, no: i + 1 } : { name, no: 1, reading: 'タク' }));

  it('名前と読みだけを消し、席の番号と並びと人狼の仲間は残す', () => {
    const moved = moveSeat(base({ seats, yourRole: 'werewolf', mates: [3] }), 1, 4);
    const cleared = clearNames(moved);
    expect(cleared.seats).toEqual(numberedSeats(moved.seats).map(({ no }) => ({ name: '', no })));
    expect(cleared.mates).toEqual(moved.mates);
    expect([hasNames(moved), hasNames(cleared)]).toEqual([true, false]);
    expect(hasNames(base({ seats: [{ name: ' ' }, { name: '', reading: 'タク' }] }))).toBe(true);
    const r = prepareRealGame(cleared, opts);
    expect(r.ok && r.game.players.map((p) => p.name)).toEqual(['1', '3', '4', '5', '2', '6', '7', '8', '9']);
  });

  it('消した後に席を動かしたり増やしたりしても、同じ番号の席に名前を戻す', () => {
    const before = base({ seats });
    const back = restoreNames(resizeChoice(moveSeat(clearNames(before), 1, 2), 10), before.seats);
    expect(back.seats.map((s) => s.name)).toEqual(['たく', 'けん', 'あや', ...NAMES.slice(3), '']);
    expect(back.seats[0]!.reading).toBe('タク');
  });
});
