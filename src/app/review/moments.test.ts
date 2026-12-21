import { describe, expect, it } from 'vitest';
import advicesJson from '../../../content/advices.v1.json';
import regulations from '../../../content/regulations.v1.json';
import rulesJson from '../../../content/rules.v1.json';
import type { AdvicesContent, RegulationsContent, RulesContent } from '@domain/content';
import { playSolo, soloGame } from '@domain/test-support/solo';
import { buildReview, type ReviewInput } from './review';
import { keyMoments } from './moments';

const rules = rulesJson as unknown as RulesContent;
const advices = advicesJson as unknown as AdvicesContent;
const v9 = (regulations as unknown as RegulationsContent).presets.find((p) => p.id === 'v9')!;

function finished(seed: number): ReviewInput {
  const { state, brain, players } = soloGame({ regulation: v9, seed, yourRole: 'villager' });
  const end = playSolo(state, brain).state;
  return {
    players,
    names: Object.fromEntries(players.map((p, i) => [p, i === 0 ? 'あなた' : `CPU${i}`])),
    roles: end.secrets.roles,
    you: end.you,
    log: end.log,
    regulation: v9,
    knowledge: end.secrets.knowledge,
    rules,
    ...(end.winner ? { winner: end.winner } : {}),
  };
}

describe('振り返りの勝負どころ（ADV-08）', () => {
  it('外れた投票の日と最後の議論の日を、定型文のアドバイスつきで出す', () => {
    let withMiss = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const input = finished(seed);
      const review = buildReview(input);
      const m = keyMoments(input, review, { advices, rules, level: 'beginner' });
      expect(m.length).toBeGreaterThan(0);
      expect(m.length).toBeLessThanOrEqual(2);
      const miss = review.votes.find((v) => !v.runoff && !v.hit);
      if (miss) {
        withMiss++;
        expect(m[0]).toMatchObject({ day: miss.day, why: 'あなたの投票が人狼に当たらなかった日' });
      }
      for (const x of m) {
        expect(x.advices.length).toBeGreaterThan(0);
        expect(x.advices.length).toBeLessThanOrEqual(2);
        for (const a of x.advices) {
          expect(advices.advices.some((c) => c.id === a.id)).toBe(true);
          expect(a.text).not.toMatch(/\{[^}]+\}/);
          expect(a.text).not.toContain('あなたさん');
        }
      }
      expect(new Set(m.map((x) => x.day)).size).toBe(m.length);
    }
    expect(withMiss).toBeGreaterThan(0);
  });
});
