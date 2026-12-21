import { describe, expect, it } from 'vitest';
import rulesJson from '../../../content/rules.v1.json';
import type { RulesContent } from '@domain/content';
import { initialKnowledge } from '@domain/gm/deal';
import { firstPlayers, logOf, P, regulationOf } from '@domain/test-support/builders';
import type { Fact, PlayerId, Role } from '@domain/types';
import { boardView, type BoardInput } from './board';

const rules = rulesJson as unknown as RulesContent;
const players = firstPlayers(9);
const NAMES = ['あなた', 'アリス', 'タク', 'ミオ', 'ケイ', 'レン', 'ハル', 'ガク', 'ヒナ'];
const names = Object.fromEntries(players.map((p, i) => [p, NAMES[i]!])) as Record<PlayerId, string>;
const ORDER: Role[] = [
  'villager',
  'seer',
  'werewolf',
  'madman',
  'villager',
  'medium',
  'knight',
  'werewolf',
  'villager',
];
const roles = Object.fromEntries(players.map((p, i) => [p, ORDER[i]!])) as Record<PlayerId, Role>;

const facts: Fact[] = [
  { kind: 'co', day: 1, by: P.B, role: 'seer' },
  { kind: 'divine', day: 1, by: P.B, target: P.C, result: 'black' },
  { kind: 'co', day: 1, by: P.D, role: 'seer' },
  { kind: 'divine', day: 1, by: P.D, target: P.C, result: 'white' },
  { kind: 'relation', day: 1, from: P.C, to: P.B, type: 'suspect' },
  { kind: 'relation', day: 1, from: P.C, to: P.H, type: 'defend' },
  { kind: 'relation', day: 1, from: P.H, to: P.C, type: 'defend' },
  { kind: 'relation', day: 1, from: P.H, to: P.C, type: 'agree' },
  { kind: 'execute', day: 1, target: P.E },
  { kind: 'attack', day: 2, target: P.F },
];

const input = (showInference: boolean): BoardInput => ({
  players,
  names,
  you: P.A,
  log: logOf(facts),
  regulation: regulationOf({ werewolf: 2, seer: 1, medium: 1, knight: 1, madman: 1, villager: 3 }),
  knowledge: initialKnowledge(players, roles)[P.A]!,
  rules,
  showInference,
});

describe('盤面（UI-07）', () => {
  it('CO 表は役職ごとに名乗った人と結果、生死は日と理由', () => {
    const v = boardView(input(true));
    expect(v.co).toEqual([
      {
        role: '占い師',
        claimants: [
          { name: 'アリス', alive: true, withdrawn: false, results: ['1日目 タク 黒'] },
          { name: 'ミオ', alive: true, withdrawn: false, results: ['1日目 タク 白'] },
        ],
      },
    ]);
    const byName = (n: string) => v.players.find((p) => p.name === n)!;
    expect(byName('ケイ')).toMatchObject({ alive: false, death: '1日目に処刑' });
    expect(byName('レン')).toMatchObject({ alive: false, death: '2日目に襲撃' });
    expect(byName('あなた').you).toBe(true);
  });

  it('人狼度は「推定」か「確定」で5%刻み、根拠は1行。あなたには付けない。矛盾とラインも出す', () => {
    const v = boardView(input(true));
    expect(v.insufficient || v.zero).toBe(false);
    const others = v.players.filter((p) => !p.you);
    for (const p of others) {
      expect(p.label).toMatch(/^(推定 \d+%|確定 人狼|確定 人間)$/);
      expect(Math.round((p.wolf ?? 0) * 100) % 5).toBe(0);
    }
    expect(v.players.find((p) => p.you)?.label).toBeUndefined();
    expect(others.some((p) => p.reason)).toBe(true);
    expect(v.findings.some((f) => f.text.includes('占い師COが2人'))).toBe(true);
    expect(v.lines.length).toBeGreaterThan(0);
    for (const l of v.lines) expect(NAMES).toContain(l.a);
  });

  it('対戦モードの進行中は人狼度・ライン・矛盾を出さない', () => {
    const v = boardView(input(false));
    expect(v.players.every((p) => p.wolf === undefined && p.label === undefined)).toBe(true);
    expect(v.lines).toEqual([]);
    expect(v.findings).toEqual([]);
    expect(v.co).toHaveLength(1);
  });
});
