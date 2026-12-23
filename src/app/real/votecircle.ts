/**
 * 投票の円で、いま何を選んでいるか（UX-17・UX-19。ADR 0028・0030）。画面を持たない純粋な関数にして、流れをテストする。
 * - target → voters: 投票先を1人、次に投票した人を何人でも選んで記録する
 * - fixWho → fixTo: 記録した票の訂正。直す人を選び、正しい投票先を選んで直すか、選ばずに票を消す
 */
export type VotePick =
  | { readonly step: 'target' }
  | { readonly step: 'voters'; readonly target: string; readonly by: readonly string[] }
  | { readonly step: 'fixWho' }
  | { readonly step: 'fixTo'; readonly who: string; readonly to?: string };

/** きょう記録した票（投票した人 → 投票先）。 */
export type Votes = ReadonlyMap<string, string>;

export const NO_PICK: VotePick = { step: 'target' };

/** 円の名前を押した。 */
export function pressName(pick: VotePick, id: string, votes: Votes): VotePick {
  switch (pick.step) {
    case 'target':
      return { step: 'voters', target: id, by: [] };
    case 'voters':
      if (id === pick.target) return NO_PICK;
      return { ...pick, by: pick.by.includes(id) ? pick.by.filter((x) => x !== id) : [...pick.by, id] };
    case 'fixWho':
      return votes.has(id) ? { step: 'fixTo', who: id } : pick;
    case 'fixTo':
      if (id === pick.who) return { step: 'fixWho' };
      // 今の投票先は選べない。選んだ名前をもう一度押すと、選んでいない状態に戻る
      if (id === votes.get(pick.who)) return pick;
      return id === pick.to ? { step: 'fixTo', who: pick.who } : { ...pick, to: id };
  }
}

/** 「訂正」を押した。選んでいる途中なら1つ前に戻し、選んでいなければ記録した票の訂正に入る（もう一度押すとやめる）。 */
export function pressCorrect(pick: VotePick, votes: Votes): VotePick {
  switch (pick.step) {
    case 'target':
      return votes.size > 0 ? { step: 'fixWho' } : pick;
    case 'voters':
      return pick.by.length > 0 ? { ...pick, by: pick.by.slice(0, -1) } : NO_PICK;
    default:
      return NO_PICK;
  }
}

/** 押せる「訂正」があるか。 */
export const canCorrect = (pick: VotePick, votes: Votes): boolean => pick.step !== 'target' || votes.size > 0;

/**
 * 押せる名前か。処刑を記録した後でも、その日の票に出てくる人は訂正で選べる
 * （処刑された人の票と、処刑された人に入れた票を直せるようにする）。
 */
export function pressable(pick: VotePick, id: string, alive: boolean, votes: Votes): boolean {
  switch (pick.step) {
    case 'fixWho':
      return votes.has(id);
    case 'fixTo':
      return id !== votes.get(pick.who) && (alive || votes.has(id) || [...votes.values()].includes(id));
    default:
      return alive;
  }
}
