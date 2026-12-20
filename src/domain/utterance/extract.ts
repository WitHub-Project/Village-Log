import type { UtteranceCategory } from '../content';
import type {
  CoFact,
  CoWithdrawFact,
  Color,
  DivineFact,
  GuardClaimFact,
  MediumFact,
  NonCoFact,
  PlayerId,
  Role,
  VoteDeclareFact,
} from '../types';
import { canonical, findNames, type Dictionary, type NameEntry } from './normalize';

/**
 * 宣言の抽出（設計 7.1-2、仕様 5.2。NLU-02）。CO・CO 撤回・占いと霊能の結果・護衛先・投票先の宣言・非 CO 宣言を
 * 正規表現の型で取り出し、確信度0.95の事実の候補にする。取れなかった発言は分類器（NLU-04）に回す。
 */

export const DECLARATION_CONFIDENCE = 0.95;

export type DeclarationFact =
  CoFact | CoWithdrawFact | NonCoFact | DivineFact | MediumFact | GuardClaimFact | VoteDeclareFact;

export type DeclarationCategory = Extract<
  UtteranceCategory,
  'co' | 'coWithdraw' | 'nonCo' | 'divineReport' | 'mediumReport' | 'guardReport' | 'voteDeclare'
>;

export interface Declaration {
  readonly category: DeclarationCategory;
  readonly fact: DeclarationFact;
  readonly confidence: number;
}

export interface ExtractContext {
  readonly speaker: PlayerId;
  readonly day: number;
  readonly names: readonly NameEntry[];
  readonly dictionary?: Dictionary;
  /** 話し手がすでに名乗っている役職（結果が占いか霊能かを決める手がかり）。 */
  readonly claimedRole?: Role;
}

/** 役職の呼び方（正規化した後の形）。 */
const ROLE_WORDS: Readonly<Record<Role, readonly string[]>> = {
  seer: ['うらないし', '占いし', '占い師', 'うらない', '占い'],
  medium: ['れいのうしゃ', 'れいばいし', '霊能者', '霊媒師', 'れいのう', '霊能', '霊媒'],
  knight: ['かりゅうど', 'かりうど', 'ないと', '狩人', '騎士', 'きし'],
  werewolf: ['おおかみ', 'じんろう', '人狼', '狼'],
  madman: ['きょうじん', '狂人'],
  villager: ['むらびと', 'すむら', '村人', '素村'],
};
const ROLE_ALT = (Object.entries(ROLE_WORDS) as [Role, readonly string[]][])
  .flatMap(([role, words]) => words.map((w) => [w, role] as const))
  .sort((a, b) => b[0].length - a[0].length);
const ROLE_RE = ROLE_ALT.map(([w]) => w).join('|');
const roleOfWord = (w: string): Role => ROLE_ALT.find(([x]) => x === w)![1];

const HON = '(?:さん|くん|ちゃん|さま|様|氏|殿)?';
const NAME = '@(\\d+)' + HON;
/** 名前の札をまたがない文字。 */
const GAP = '(?:(?!@\\d)[^。!?])';

const FILLERS =
  '(?:はい|ええ|えっと|えー|あの|あのー|じゃあ|では|それでは|一応|いちおう|実は|じつは|わたくし|わたし|あたし|私|僕|ぼく|俺|おれ|自分|うち|本物の|ほんものの|本当の|ほんとうの|真の|ただの|普通の|ふつうの|は|が|も|、|,|\\s)*';
/** 名乗りの結び（「だ」は文や句の終わりだけ。「占い師だけ」「人狼だと」を取らない）。 */
const CO_TAIL =
  '(?:co|です(?![かけ])|でーす|だよ|だ(?=$|[。!、,\\s])|になります|をやって(?:い)?ます|やって(?:い)?ます|として名乗|を名乗|をなの|名乗)';
const CO_AT_START = new RegExp('^' + FILLERS + '(' + ROLE_RE + ')(?:の方)?' + CO_TAIL);
const CO_ANYWHERE = new RegExp('(' + ROLE_RE + ')co', 'g');
const ANY_ROLE = new RegExp(ROLE_RE);
const WITHDRAW = /撤回|取り下げ|とりさげ|取り消|とりけし|嘘でした|うそでした|騙りでした|かたりでした/;
const NON_CO =
  /非co|ひco|役職(?:は)?(?:なし|無し|ない|ありません)|co(?:は)?(?:なし|無し|ないです|ありません)/;
/** 推量・否定（CO と結果は取らない）。 */
const HEDGE =
  /思|かも|っぽ|ぽい|気がする|たぶん|多分|なら|れば|もし|怪し|らしい|じゃない|じゃなく|ではない|ではなく|ません/;
/** 仮定（投票先の宣言も取らない）。 */
const CONDITIONAL = /なら|れば|もし|だったら/;
const QUESTION_END = /(?:\?|か|かな|かね|っけ)[。!]?$/;

const RESULT = new RegExp(NAME + '(' + GAP + '{0,12}?)(白|黒|しろ|くろ|人間|人狼)', 'g');
const COLOR_STRICT_TAIL = /^(?:でし|です|だっ|判定|$|、|,|。)/;
const COLOR_BAD_TAIL = /^(?:い|く|っぽ|ぽ|そう|め|寄|より|目|視|かった|け)/;
const GUARD_BEFORE = new RegExp(
  NAME +
    '(?:を|は|、)?' +
    GAP +
    '{0,6}?(?:守|まも|護衛|ごえい)(?:った|りました|ってました|っていました|ってた|しました|した|してました|していました|成功|に成功)',
  'g',
);
const GUARD_AFTER = new RegExp(
  '(?:護衛先|ごえい先|守った(?:の|人|先)?|護衛した(?:の|人|先)?)(?:は|、|:)?' + GAP + '{0,3}?' + NAME,
  'g',
);
const VOTE_BEFORE = new RegExp(NAME + '(?:に|へ)' + GAP + '{0,4}?(投票|入れ|いれ|一票|1票|票)', 'g');
const VOTE_AFTER = new RegExp('投票先(?:は|を|、|:)?' + GAP + '{0,3}?' + NAME, 'g');
const PAST_OR_NEG = /^(?:し)?(?:た|ました|てた|ていた|てました|ない|ません|ず|なかった)/;
const MEDIUM_HINT = /霊能|霊媒|れいのう|処刑|吊/g;
const SEER_HINT = /占|うらな/g;
/** 直前に別の人が主語として出ている（「Bさんは Aさんに白」は話し手の宣言でない）。 */
const OTHER_SUBJECT = new RegExp(NAME + '(?:が|は|の)(?:昨日|きのう|今日|きょう|昨夜|白先の|黒先の|、)?$');
const HAS_NAME = /@\d/;

interface Prepared {
  /** 名前を「@番号」の札にした文。 */
  readonly text: string;
  readonly ids: readonly PlayerId[];
}

function prepare(raw: string, ctx: ExtractContext): Prepared {
  const text = canonical(raw, ctx.dictionary);
  const matches = findNames(text, ctx.names);
  let out = '';
  let last = 0;
  const ids: PlayerId[] = [];
  for (const m of matches) {
    out += text.slice(last, m.start) + '@' + String(ids.length);
    ids.push(m.id);
    last = m.end;
  }
  return { text: out + text.slice(last), ids };
}

function lastIndex(re: RegExp, s: string): number {
  let at = -1;
  for (const m of s.matchAll(re)) at = m.index;
  return at;
}

/** 発言から宣言を取り出す（同じ事実は1つにまとめる）。 */
export function extractDeclarations(raw: string, ctx: ExtractContext): Declaration[] {
  const { text, ids } = prepare(raw, ctx);
  const out = new Map<string, Declaration>();
  const add = (category: DeclarationCategory, fact: DeclarationFact) => {
    const key = JSON.stringify(fact);
    if (!out.has(key)) out.set(key, { category, fact, confidence: DECLARATION_CONFIDENCE });
  };
  const by = ctx.speaker;
  const day = ctx.day;
  const who = (index: string | undefined): PlayerId | undefined =>
    index === undefined ? undefined : ids[Number(index)];
  let claimed: Role | undefined = ctx.claimedRole;

  let offset = 0;
  for (const sentence of text.split(/(?<=[。!?\n])/)) {
    const start = offset + (sentence.length - sentence.trimStart().length);
    offset += sentence.length;
    const s = sentence.trim();
    if (!s || QUESTION_END.test(s)) continue;

    // 非 CO（「役職はありません」は否定を含むので推量の判定より先に見る）
    const nonCoAt = s.search(NON_CO);
    if (nonCoAt >= 0 && !HAS_NAME.test(s.slice(0, nonCoAt))) add('nonCo', { kind: 'nonCo', day, by });

    // 投票先の宣言（理由を添えた宣言が多いので、推量では落とさず、仮定だけ落とす）
    if (!CONDITIONAL.test(s)) {
      for (const m of s.matchAll(VOTE_BEFORE)) {
        const target = who(m[1]);
        const tail = s.slice(m.index + m[0].length);
        if (target === undefined || target === by || PAST_OR_NEG.test(tail)) continue;
        if (OTHER_SUBJECT.test(s.slice(0, m.index))) continue;
        add('voteDeclare', { kind: 'voteDeclare', day, by, target });
      }
      for (const m of s.matchAll(VOTE_AFTER)) {
        const target = who(m[1]);
        if (target === undefined || target === by || OTHER_SUBJECT.test(s.slice(0, m.index))) continue;
        add('voteDeclare', { kind: 'voteDeclare', day, by, target });
      }
    }
    if (HEDGE.test(s)) continue;

    // CO 撤回（CO より先に見る）
    if (WITHDRAW.test(s) && (s.includes('co') || ANY_ROLE.test(s)) && !HAS_NAME.test(s)) {
      add('coWithdraw', { kind: 'coWithdraw', day, by });
      continue;
    }

    // CO（文頭の「占い師です」と、文中の「占い師CO」）
    const coRoles: Role[] = [];
    let clauseAt = 0;
    for (const clause of s.split(/(?<=、|,)/)) {
      const co = HAS_NAME.test(s.slice(0, clauseAt)) ? null : CO_AT_START.exec(clause);
      if (co) coRoles.push(roleOfWord(co[1]!));
      clauseAt += clause.length;
    }
    for (const m of s.matchAll(CO_ANYWHERE)) {
      const before = s.slice(0, m.index);
      if (/(?:の|対抗)$/.test(before) || HAS_NAME.test(before)) continue;
      coRoles.push(roleOfWord(m[1]!));
    }
    for (const role of coRoles) {
      if (role === 'villager') add('nonCo', { kind: 'nonCo', day, by });
      else {
        add('co', { kind: 'co', day, by, role });
        claimed = role;
      }
    }

    // 占い・霊能の結果（直前に出た「占」「霊能」で見分け、なければ名乗っている役職）
    for (const m of s.matchAll(RESULT)) {
      const target = who(m[1]);
      const color = m[3]!;
      const tail = s.slice(m.index + m[0].length);
      if (target === undefined || target === by || COLOR_BAD_TAIL.test(tail)) continue;
      if ((color === '人間' || color === '人狼') && !COLOR_STRICT_TAIL.test(tail)) continue;
      if (OTHER_SUBJECT.test(s.slice(0, m.index))) continue;
      const result: Color = color === '白' || color === 'しろ' || color === '人間' ? 'white' : 'black';
      const upto = text.slice(0, start + m.index + m[0].length);
      const medium = lastIndex(MEDIUM_HINT, upto);
      const seer = lastIndex(SEER_HINT, upto);
      const isMedium = medium !== seer ? medium > seer : claimed === 'medium';
      if (isMedium) add('mediumReport', { kind: 'medium', day, by, target, result });
      else add('divineReport', { kind: 'divine', day, by, target, result });
    }

    // 護衛先
    for (const re of [GUARD_BEFORE, GUARD_AFTER])
      for (const m of s.matchAll(re)) {
        const target = who(m[1]);
        if (target === undefined || target === by || OTHER_SUBJECT.test(s.slice(0, m.index))) continue;
        add('guardReport', { kind: 'guardClaim', day, by, target });
      }
  }
  return [...out.values()];
}
