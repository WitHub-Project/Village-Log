import { describe, expect, it } from 'vitest';
import { roleCounts } from '@domain/types';
import { readFileSync } from 'node:fs';
import type { CharactersContent, PersonalitiesContent, RegulationsContent } from '@domain/content/types';
import { MANUAL, prepareSoloGame, profileOf, regulationOf, soloOptions, type SoloChoice } from './setup';

// 本物の配信データ（content/）で確かめる
const read = <T>(name: string) =>
  JSON.parse(readFileSync(new URL(`../../../content/${name}`, import.meta.url), 'utf8')) as T;
const opts = soloOptions(
  read<RegulationsContent>('regulations.v1.json'),
  read<CharactersContent>('characters.v1.json'),
);
const run = (patch: Partial<SoloChoice>, seed = 1) =>
  prepareSoloGame({ ...opts.defaults, ...patch }, opts, 'g1', seed);

describe('CPU のプロフィール（CPU-18）', () => {
  it('性格の数値と、話し方を分ける副題を渡す', () => {
    const { characters } = read<CharactersContent>('characters.v1.json');
    const { personalities } = read<PersonalitiesContent>('personalities.v1.json');
    for (const c of characters)
      expect(profileOf(c, personalities)).toEqual({
        personality: c.personality,
        params: personalities.find((p) => p.id === c.personality),
        gender: c.gender,
        subtitle: c.subtitle,
      });
    expect(
      profileOf(
        characters.find((c) => c.name === 'ガク')!,
        personalities,
      ).subtitle,
    ).toBe('Bold');
  });
});

describe('ソロの設定（UI-04）', () => {
  it('初期値は 9人村・おまかせ・初級・5ラウンド・対戦（仕様 6.2）で、ソロのプリセットだけ', () => {
    expect(opts.defaults).toMatchObject({
      regulationId: 'v9',
      yourRole: 'auto',
      difficulty: 'easy',
      rounds: 5,
      mode: 'battle',
      cpu: 'auto',
    });
    expect(opts.presets.every((p) => p.solo)).toBe(true);
    expect(opts.presets.some((p) => p.id === 'v15')).toBe(false);
  });

  it('おまかせの CPU は人数−1人を重ならずに選び、シードで決まる', () => {
    const a = run({});
    const b = run({});
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.game.characters).toHaveLength(8);
    expect(new Set(a.game.characters).size).toBe(8);
    expect(a.game.characters).toEqual(b.game.characters);
    expect(a.game.yourRole).toBeUndefined();
    const other = run({}, 2);
    expect(other.ok && other.game.characters).not.toEqual(a.game.characters);
  });

  it('CPU の指定は人数がそろわないと始められない', () => {
    const ids = opts.characters.map((x) => x.id);
    expect(run({ cpu: ids.slice(0, 7) })).toEqual({
      ok: false,
      errors: ['CPU を8人選んでください（いま7人）'],
    });
    const ok = run({ cpu: ids.slice(0, 8) });
    expect(ok.ok && ok.game.characters).toEqual(ids.slice(0, 8));
    expect(run({ cpu: [ids[0]!, ids[0]!, ...ids.slice(2, 8)] }).ok).toBe(false);
    expect(run({ cpu: ['nobody', ...ids.slice(1, 8)] }).ok).toBe(false);
  });

  it('自分の役職の指定は構成にある役職だけ', () => {
    const r = run({ yourRole: 'seer' });
    expect(r.ok && r.game.yourRole).toBe('seer');
    const v5 = run({ regulationId: 'v5', yourRole: 'knight' });
    expect(v5).toEqual({ ok: false, errors: ['指定した役職がこの構成にありません'] });
  });

  it('議論のラウンドは3〜8', () => {
    expect(run({ rounds: 3 }).ok).toBe(true);
    expect(run({ rounds: 8 }).ok).toBe(true);
    expect(run({ rounds: 2 }).ok).toBe(false);
    expect(run({ rounds: 9 }).ok).toBe(false);
  });

  it('手動の構成は検証し、分かる文で誤りを返す', () => {
    const roles = roleCounts({ villager: 3, seer: 1, werewolf: 1, madman: 1 });
    const ok = run({ regulationId: MANUAL, roles });
    expect(ok.ok && ok.game.regulation).toMatchObject({ id: MANUAL, name: '6人村（手動）', roles });
    expect(
      regulationOf(
        { ...opts.defaults, regulationId: MANUAL, roles: roleCounts({ villager: 4, werewolf: 1 }) },
        opts,
      )?.firstNightSeer,
    ).toBe('none');
    const noWolf = run({ regulationId: MANUAL, roles: roleCounts({ villager: 5, seer: 1 }) });
    expect(noWolf.ok === false && noWolf.errors).toContain('人狼を1人以上にしてください');
    const twoSeers = run({ regulationId: MANUAL, roles: roleCounts({ villager: 4, seer: 2, werewolf: 1 }) });
    expect(twoSeers.ok === false && twoSeers.errors).toContain('占い師は0〜1人です');
    const many = run({ regulationId: MANUAL, roles: roleCounts({ villager: 3, werewolf: 3 }) });
    expect(many.ok === false && many.errors).toContain('人狼が多すぎます（人間より少なくしてください）');
    const big = run({ regulationId: MANUAL, roles: roleCounts({ villager: 11, seer: 1, werewolf: 2 }) });
    expect(big.ok === false && big.errors.some((e) => e.startsWith('CPU は'))).toBe(true);
    expect(run({ regulationId: 'unknown' })).toEqual({ ok: false, errors: ['役職の構成を選んでください'] });
  });

  it('ニックネーム（UX-08）: 前後の空白を除いて使い、空なら付けない。長すぎる・CPU と同じ名前は始められない', () => {
    const a = run({ nickname: '  まこ  ' });
    expect(a.ok && a.game.nickname).toBe('まこ');
    const b = run({ nickname: '' });
    expect(b.ok && b.game.nickname).toBeUndefined();
    expect(run({ nickname: 'あいうえおかきくけこさ' })).toEqual({
      ok: false,
      errors: ['ニックネームは10文字までです'],
    });
    expect(run({ nickname: opts.characters[0]!.name })).toEqual({
      ok: false,
      errors: ['ニックネームは CPU のキャラクターと違う名前にしてください'],
    });
  });
});
