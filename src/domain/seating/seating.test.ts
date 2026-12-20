import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { boardOf, firstPlayers, P } from '../test-support/builders';
import type { Fact, PlayerId } from '../types';
import {
  angleDiff,
  layoutSeats,
  MAX_SEATS,
  nextSpeakers,
  normalize,
  pickSeat,
  TABLE_SHAPES,
  vibrationMs,
  type Seat,
} from './seating';

const toward = (s: Seat, r = 100): [number, number] => [
  r * Math.cos((s.angle * Math.PI) / 180),
  r * Math.sin((s.angle * Math.PI) / 180),
];
const at = (deg: number, r = 100): [number, number] => [
  r * Math.cos((deg * Math.PI) / 180),
  r * Math.sin((deg * Math.PI) / 180),
];
const all = () => true;

describe('席の並び（REAL-01）', () => {
  it('円卓: あなたは真下、時計回りに 360°÷人数ごと', () => {
    const seats = layoutSeats(firstPlayers(8), 'round');
    expect(seats.map((s) => Math.round(s.angle))).toEqual([90, 135, 180, 225, 270, 315, 0, 45]);
    expect(seats[0]).toMatchObject({ x: 0, y: 1 });
  });

  it('どの形・人数でも: あなたは真下、席は重ならず、時計回りの順、範囲の中', async () => {
    await fc.assert(
      fc.property(fc.constantFrom(...TABLE_SHAPES), fc.integer({ min: 1, max: MAX_SEATS }), (shape, n) => {
        const seats = layoutSeats(firstPlayers(n), shape);
        expect(seats).toHaveLength(n);
        expect(seats[0]!.angle).toBeCloseTo(90);
        expect(seats[0]!.x).toBe(0);
        const turn = seats.map((s) => normalize(s.angle - 90));
        for (let i = 1; i < n; i++) expect(turn[i]!).toBeGreaterThan(turn[i - 1]!);
        for (const s of seats) {
          expect(Math.abs(s.x)).toBeLessThanOrEqual(1);
          expect(Math.abs(s.y)).toBeLessThanOrEqual(1);
        }
        const keys = new Set(seats.map((s) => `${s.x.toFixed(6)},${s.y.toFixed(6)}`));
        expect(keys.size).toBe(n);
      }),
    );
  });

  it('長机は上下の2辺、コの字は上が開いた3辺', () => {
    const long = layoutSeats(firstPlayers(10), 'long');
    expect(long.every((s) => Math.abs(Math.abs(s.y) - 0.6) < 1e-9)).toBe(true);
    expect(long.filter((s) => s.y < 0)).toHaveLength(5);
    const u = layoutSeats(firstPlayers(9), 'ushape');
    expect(u.every((s) => s.y > -0.81)).toBe(true);
    expect(u.some((s) => s.x === -1) && u.some((s) => s.x === 1)).toBe(true);
  });

  it('席の数は1〜15', () => {
    expect(() => layoutSeats([], 'round')).toThrow();
    expect(() =>
      layoutSeats(
        Array.from({ length: 16 }, (_, i) => `p${i}` as PlayerId),
        'round',
      ),
    ).toThrow();
  });
});

describe('方向スワイプで席を選ぶ（REAL-01）', () => {
  const seats = layoutSeats(firstPlayers(8), 'round');

  it('24px 未満は話者未定。それ以上は角度が最も近い席', () => {
    expect(pickSeat(seats, all, 10, 15)).toBeNull();
    expect(pickSeat(seats, all, ...toward(seats[3]!, 24))).toBe(seats[3]!.player);
    expect(pickSeat(seats, all, ...at(180 + 10))).toBe(seats[2]!.player); // 180° の席
  });

  it('死亡した人の席は選べず、次に近い生存者を選ぶ', () => {
    const dead = seats[2]!.player;
    const got = pickSeat(seats, (p) => p !== dead, ...at(185));
    expect(got).toBe(seats[3]!.player);
    expect(pickSeat(seats, () => false, ...at(185))).toBeNull();
  });

  it('境目を8°こえるまで切り替えない（ヒステリシス）', () => {
    // 180° と 225° の境目は 202.5°
    const cur = seats[2]!.player;
    expect(pickSeat(seats, all, ...at(202.5 + 5), cur)).toBe(cur);
    expect(pickSeat(seats, all, ...at(202.5 + 9), cur)).toBe(seats[3]!.player);
    // 選んでいなければすぐ近い方
    expect(pickSeat(seats, all, ...at(202.5 + 5))).toBe(seats[3]!.player);
    // 今の席が死亡したら、ヒステリシスなし
    expect(pickSeat(seats, (p) => p !== cur, ...at(190), cur)).not.toBe(cur);
  });

  it('どんな方向でも、選んでいなければ角度の差が最小の生存者', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: MAX_SEATS }),
        fc.double({ min: 0, max: 359.999, noNaN: true }),
        fc.array(fc.boolean(), { minLength: MAX_SEATS, maxLength: MAX_SEATS }),
        (n, deg, life) => {
          const ss = layoutSeats(firstPlayers(n), 'round');
          const alive = (p: PlayerId) => life[ss.findIndex((s) => s.player === p)] !== false;
          const got = pickSeat(ss, alive, ...at(deg));
          const living = ss.filter((s) => alive(s.player));
          if (living.length === 0) {
            expect(got).toBeNull();
            return;
          }
          const min = Math.min(...living.map((s) => angleDiff(deg, s.angle)));
          const chosen = ss.find((s) => s.player === got)!;
          expect(angleDiff(deg, chosen.angle)).toBeCloseTo(min, 9);
        },
      ),
    );
  });

  it('振動は向かいの席ほど長い', () => {
    expect(vibrationMs(seats[0]!)).toBe(20);
    expect(vibrationMs(seats[4]!)).toBe(60);
    expect(vibrationMs(seats[1]!)).toBeLessThan(vibrationMs(seats[3]!));
  });
});

describe('次の話者候補（REAL-01）', () => {
  const players = firstPlayers(6);
  const rel = (
    from: PlayerId,
    to: PlayerId,
    type: 'question' | 'suspect' | 'answer' | 'agree',
    day = 1,
  ): Fact => ({
    kind: 'relation',
    day,
    from,
    to,
    type,
  });

  it('名指しされてまだ答えていない人を先に、次に席順で次の人（最大2席）', () => {
    const board = boardOf(players, [{ kind: 'phase', day: 1, phase: 'day' }, rel(P.A, P.D, 'question')]);
    expect(nextSpeakers(board, players, P.A)).toEqual([P.D, P.B]);
    // 答えたら外れる
    const answered = boardOf(players, [
      { kind: 'phase', day: 1, phase: 'day' },
      rel(P.A, P.D, 'question'),
      rel(P.D, P.A, 'answer'),
    ]);
    expect(nextSpeakers(answered, players, P.D)).toEqual([P.E]);
    // 名指しが多くても2席まで。同意は名指しではない
    const many = boardOf(players, [
      { kind: 'phase', day: 1, phase: 'day' },
      rel(P.A, P.C, 'suspect'),
      rel(P.B, P.E, 'question'),
      rel(P.A, P.F, 'agree'),
    ]);
    expect(nextSpeakers(many, players, P.B)).toEqual([P.C, P.E].reverse());
  });

  it('席順は死亡した人を飛ばし、直前の話者がいなければ名指しだけ', () => {
    const board = boardOf(players, [
      { kind: 'phase', day: 1, phase: 'day' },
      { kind: 'execute', day: 1, target: P.B },
    ]);
    expect(nextSpeakers(board, players, P.A)).toEqual([P.C]);
    expect(nextSpeakers(board, players, undefined)).toEqual([]);
    expect(nextSpeakers(board, players, P.F)).toEqual([P.A]);
  });
});
