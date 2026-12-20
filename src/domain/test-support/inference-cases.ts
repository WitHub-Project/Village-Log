import type { Board } from '../board';
import { EMPTY_KNOWLEDGE, type Fact, type Knowledge, type Regulation } from '../types';
import { boardOf, firstPlayers, P, regulationOf } from './builders';

/** 推理のベンチマークの重いケース（設計 6.4。INF-04・TV-02 で共有する）。 */
export interface InferenceCase {
  readonly name: string;
  readonly players: number;
  readonly board: Board;
  readonly regulation: Regulation;
  readonly knowledge: Knowledge;
  /** 予算（ms。設計 6.4 の目標）。 */
  readonly budgetMs: number;
}

const { A, B, C, D, E, F, G, H, I, J, K } = P;

const co = (by: (typeof P)[keyof typeof P], role: 'seer' | 'medium' | 'knight'): Fact => ({
  kind: 'co',
  day: 1,
  by,
  role,
});

export function inferenceCases(): InferenceCase[] {
  const nine = regulationOf({ werewolf: 2, seer: 1, medium: 1, knight: 1, madman: 1, villager: 3 });
  const twelve = regulationOf({ werewolf: 3, seer: 1, medium: 1, knight: 1, madman: 1, villager: 5 });
  const fifteen = regulationOf({ werewolf: 3, seer: 1, medium: 1, knight: 1, madman: 1, villager: 8 });
  const facts9: Fact[] = [
    co(A, 'seer'),
    co(B, 'seer'),
    co(C, 'medium'),
    co(D, 'knight'),
    { kind: 'divine', day: 1, by: A, target: E, result: 'white' },
    { kind: 'divine', day: 1, by: B, target: F, result: 'black' },
  ];
  const facts12: Fact[] = [
    co(A, 'seer'),
    co(B, 'seer'),
    co(C, 'seer'),
    co(D, 'medium'),
    co(E, 'medium'),
    co(F, 'knight'),
    { kind: 'divine', day: 1, by: A, target: G, result: 'white' },
    { kind: 'divine', day: 1, by: B, target: H, result: 'black' },
  ];
  const facts15: Fact[] = [
    co(A, 'seer'),
    co(B, 'seer'),
    co(C, 'seer'),
    co(D, 'medium'),
    co(E, 'medium'),
    co(F, 'knight'),
    co(G, 'knight'),
    { kind: 'divine', day: 1, by: A, target: H, result: 'white' },
    { kind: 'divine', day: 1, by: B, target: I, result: 'black' },
    { kind: 'divine', day: 1, by: C, target: J, result: 'white' },
    { kind: 'execute', day: 1, target: K },
  ];
  return [
    {
      name: '9人村（占い2・霊能1・騎士1 CO）',
      players: 9,
      board: boardOf(firstPlayers(9), facts9),
      regulation: nine,
      knowledge: EMPTY_KNOWLEDGE,
      budgetMs: 50,
    },
    {
      name: '12人村（占い3・霊能2・騎士1 CO）',
      players: 12,
      board: boardOf(firstPlayers(12), facts12),
      regulation: twelve,
      knowledge: EMPTY_KNOWLEDGE,
      budgetMs: 150,
    },
    {
      name: '15人村（占い3・霊能2・騎士2 CO）',
      players: 15,
      board: boardOf(firstPlayers(15), facts15),
      regulation: fifteen,
      knowledge: EMPTY_KNOWLEDGE,
      budgetMs: 300,
    },
    {
      name: '15人村（同上・村人陣営も騙れる設定）',
      players: 15,
      board: boardOf(firstPlayers(15), facts15),
      regulation: { ...fifteen, villagersNeverLie: false },
      knowledge: EMPTY_KNOWLEDGE,
      budgetMs: 300,
    },
  ];
}
