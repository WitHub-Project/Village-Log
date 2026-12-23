import { describe, expect, it } from 'vitest';
import { canCorrect, NO_PICK, pressable, pressCorrect, pressName, type VotePick } from './votecircle';

const none = new Map<string, string>();
/** あや・けん → そう、そう → あや。 */
const votes = new Map([
  ['あや', 'そう'],
  ['けん', 'そう'],
  ['そう', 'あや'],
]);
const names = (pick: VotePick, ids: readonly string[], v = none) =>
  ids.reduce((p, id) => pressName(p, id, v), pick);

describe('投票の円（UX-17）', () => {
  it('投票先を選び、投票した人を何人でも選ぶ。投票先をもう一度押すと選び直す', () => {
    const picked = names(NO_PICK, ['そう', 'たく', 'あや', 'けん', 'あや']);
    expect(picked).toEqual({ step: 'voters', target: 'そう', by: ['たく', 'けん'] });
    expect(pressName(picked, 'そう', none)).toEqual(NO_PICK);
  });
});

describe('投票の円の訂正（UX-19）', () => {
  it('選んでいる途中は、最後に選んだ名前から1つずつ戻る', () => {
    let pick = names(NO_PICK, ['そう', 'たく', 'あや']);
    pick = pressCorrect(pick, votes);
    expect(pick).toEqual({ step: 'voters', target: 'そう', by: ['たく'] });
    pick = pressCorrect(pick, votes);
    expect(pick).toEqual({ step: 'voters', target: 'そう', by: [] });
    expect(pressCorrect(pick, votes)).toEqual(NO_PICK);
  });

  it('選んでいなければ、直す人 → 正しい投票先の順に選ぶ。もう一度押すとやめる', () => {
    const fix = pressCorrect(NO_PICK, votes);
    expect(fix).toEqual({ step: 'fixWho' });
    // 票のない人は選べない
    expect(pressName(fix, 'たく', votes)).toBe(fix);
    const who = pressName(fix, 'あや', votes);
    expect(who).toEqual({ step: 'fixTo', who: 'あや' });
    // 今の投票先は選べない
    expect(pressName(who, 'そう', votes)).toBe(who);
    const to = pressName(who, 'みお', votes);
    expect(to).toEqual({ step: 'fixTo', who: 'あや', to: 'みお' });
    expect(pressName(to, 'りく', votes)).toEqual({ step: 'fixTo', who: 'あや', to: 'りく' });
    expect(pressName(to, 'みお', votes)).toEqual(who);
    expect(pressName(to, 'あや', votes)).toEqual(fix);
    for (const p of [fix, who, to]) expect(pressCorrect(p, votes)).toEqual(NO_PICK);
  });

  it('記録した票も選んだ名前もなければ、訂正するものがない', () => {
    expect(canCorrect(NO_PICK, none)).toBe(false);
    expect(pressCorrect(NO_PICK, none)).toEqual(NO_PICK);
    expect(canCorrect(NO_PICK, votes)).toBe(true);
    expect(canCorrect(names(NO_PICK, ['そう']), none)).toBe(true);
  });

  it('処刑を記録した後でも、その日の票に出てくる人は訂正で選べる', () => {
    const dead = (pick: VotePick, id: string) => pressable(pick, id, false, votes);
    const alive = (pick: VotePick, id: string) => pressable(pick, id, true, votes);
    expect(dead(NO_PICK, 'そう')).toBe(false);
    expect(dead({ step: 'fixWho' }, 'そう')).toBe(true);
    expect(alive({ step: 'fixWho' }, 'たく')).toBe(false);
    // たくの票を直すとき、処刑された「そう」も投票先に選べる。前の日に亡くなった人は選べない
    const v = new Map([...votes, ['たく', 'みお']]);
    expect(pressable({ step: 'fixTo', who: 'たく' }, 'そう', false, v)).toBe(true);
    expect(pressable({ step: 'fixTo', who: 'たく' }, 'なな', false, v)).toBe(false);
    expect(pressable({ step: 'fixTo', who: 'たく' }, 'みお', true, v)).toBe(false);
  });
});
