import { ROLE_LABELS, ROLES, teamOf, totalPlayers, type Role, type RoleCounts } from '@domain/types';

/**
 * 役職ガイドの文と、人数ごとの役職の表（UX-21。ADR 0032）。
 * 決まりごと（初日の夜・護衛・白と黒・勝ち負け）は domain/rules と配信データの構成に合わせてある。
 * 規則を変えたら、ここと「遊び方」（ui/screens/Guide.tsx）も直す。人数の表は guide.test.ts が配信データと比べる。
 */
export interface RoleGuide {
  /** ひとことで言うと。 */
  readonly summary: string;
  /** できること。 */
  readonly can: string;
  /** 覚えておくこと。 */
  readonly notes: readonly string[];
  /** はじめてのコツ。 */
  readonly tip: string;
}

export const ROLE_GUIDES: Readonly<Record<Role, RoleGuide>> = {
  villager: {
    summary: '話し合いと投票で人狼を追いつめる、村の主役です。',
    can: '特別な力はなく、夜にすることもありません。昼の話し合いで人狼を見つけ、投票で処刑します。',
    notes: [
      'このサイトの推理は「村人は役職があるとうそをつかない」という前提で計算します。役職を名乗らずに遊ぶのが基本です。',
    ],
    tip: '「〇〇さんが怪しい」と言うときは、理由も一緒に話しましょう。黙っていると、人狼だと疑われやすくなります。',
  },
  seer: {
    summary: '毎晩1人を占い、人狼かどうかを知る役職です。',
    can: '夜に、生きている人を1人選んで占います。人狼なら「黒」、人狼でなければ「白」と分かります。',
    notes: [
      '狂人を占っても「白」と出ます。白だからといって、村の味方とは限りません。',
      '初日の夜は自分では選ばず、人狼でない人が1人知らされます。リアルの村では、設定の「くわしいルール」で変えられます。',
    ],
    tip: '占った結果は、名乗って伝えないと村の役に立ちません。人狼が占い師のふりをすることもあるので、その人を占った理由も話すと信じてもらいやすくなります。',
  },
  medium: {
    summary: '処刑された人が、人狼だったかどうかを知る役職です。',
    can: '処刑があった次の朝に、その人が人狼なら「黒」、人狼でなければ「白」と分かります。夜に選ぶことはありません。',
    notes: [
      '狂人が処刑されたときも「白」と出ます。',
      '夜に襲われた人のことは分かりません。結果が出るのは、早くて2日目の朝です。',
    ],
    tip: '占い師の結果と比べましょう。占い師が「黒」と言った人が、処刑のあとに「白」と出たら、どちらかがうそをついています。',
  },
  knight: {
    summary: '夜に1人を守り、人狼の襲撃を防ぐ役職です。',
    can: '夜に、自分以外の生きている人を1人選んで守ります。その人が人狼に襲われても、命は助かります。',
    notes: [
      '自分を守ることはできません。',
      '同じ人を2晩続けて守ることもできません。リアルの村では、設定の「くわしいルール」で変えられます。',
      '初日の夜は守れません。',
    ],
    tip: '名乗ると人狼に狙われやすいので、ふだんは隠しておきます。占い師など、村に大切な人を守りましょう。',
  },
  werewolf: {
    summary: '昼は村人のふりをして、夜に1人を襲う役職です。',
    can: '夜に、仲間の人狼と1人を選んで襲います。人狼が2人以上いる村では、誰が仲間かを初めから知っています。',
    notes: [
      '人狼どうしは襲えません。騎士が守っている人を襲うと、失敗します。',
      '初日の夜は襲えません。リアルの村では、設定の「くわしいルール」で変えられます。',
      '狂人が誰かは、人狼にも分かりません。',
    ],
    tip: '占い師などのふりをして、村を迷わせる手もあります。仲間をかばいすぎると、2人のつながりを疑われます。',
  },
  madman: {
    summary: '人間なのに、人狼の味方をする役職です。',
    can: '特別な力はなく、夜にすることもありません。昼にうそをついて村を迷わせ、人狼陣営を勝たせます。',
    notes: [
      '占いでも霊能でも「白」と出ます。勝ち負けを決める人数でも、人狼ではなく人間として数えます。',
      '誰が人狼かは知りません。人狼からも、あなたが狂人だとは分かりません。',
      '自分が生き残っていても、人狼が全員いなくなると負けです。',
    ],
    tip: '占い師のふりをして、うその結果を伝えるのがよくある作戦です。本物の人狼に「黒」と言わないように気をつけましょう。',
  },
};

const TEAM_LABELS = { village: '村人陣営', wolf: '人狼陣営' } as const;

export interface RoleEntry extends RoleGuide {
  readonly role: Role;
  readonly label: string;
  readonly team: string;
}

/** 役職ガイドに出す順（村人陣営、人狼陣営の順）。 */
export const ROLE_ENTRIES: readonly RoleEntry[] = ROLES.map((role) => ({
  role,
  label: ROLE_LABELS[role],
  team: TEAM_LABELS[teamOf(role)],
  ...ROLE_GUIDES[role],
}));

/** 人数ごとの役職の数（村人・占い師・霊能者・騎士・人狼・狂人。ROLES の順）。 */
const VILLAGE_ROWS = [
  [2, 1, 0, 0, 1, 1],
  [2, 1, 0, 1, 1, 1],
  [2, 1, 1, 1, 1, 1],
  [2, 1, 1, 1, 2, 1],
  [3, 1, 1, 1, 2, 1],
  [4, 1, 1, 1, 2, 1],
  [5, 1, 1, 1, 2, 1],
  [5, 1, 1, 1, 3, 1],
  [8, 1, 1, 1, 3, 1],
] as const;

export interface VillageRow {
  readonly players: number;
  readonly roles: RoleCounts;
}

export const VILLAGES: readonly VillageRow[] = VILLAGE_ROWS.map((row) => {
  const roles = Object.fromEntries(ROLES.map((r, i) => [r, row[i] ?? 0])) as Record<Role, number>;
  return { players: totalPlayers(roles), roles };
});
