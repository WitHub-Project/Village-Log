import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { RegulationsContent } from '@domain/content';
import { ROLES } from '@domain/types';
import { ROLE_ENTRIES, VILLAGES } from './guide';

const { presets } = JSON.parse(
  readFileSync(new URL('../../content/regulations.v1.json', import.meta.url), 'utf8'),
) as RegulationsContent;

describe('役職ガイド（UX-21）', () => {
  it('すべての役職の説明がある', () => {
    expect(ROLE_ENTRIES.map((e) => e.role)).toEqual([...ROLES]);
    for (const e of ROLE_ENTRIES) {
      expect(e.notes.length).toBeGreaterThan(0);
      for (const text of [e.summary, e.can, e.tip, ...e.notes]) expect(text).toMatch(/。$/);
    }
  });

  it('陣営は、狂人だけが人間の人狼陣営', () => {
    expect(ROLE_ENTRIES.filter((e) => e.team === '人狼陣営').map((e) => e.label)).toEqual(['人狼', '狂人']);
  });

  it('人数ごとの役職の表が、配信データの構成と同じ', () => {
    expect(VILLAGES.map((v) => v.roles)).toEqual(presets.map((p) => p.roles));
    expect(VILLAGES.map((v) => `${v.players}人村`)).toEqual(presets.map((p) => p.name.replace(/（.*$/, '')));
  });

  it('文に書いた規則が、配信データの規則と同じ', () => {
    for (const p of presets) {
      expect(p).toMatchObject({
        firstNightSeer: 'random-white',
        firstNightAttack: false,
        consecutiveGuard: false,
        runoffTie: 'none',
        villagersNeverLie: true,
      });
    }
  });
});
