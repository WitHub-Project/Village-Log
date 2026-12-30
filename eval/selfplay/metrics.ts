/**
 * 自動対戦の指標（CPU-17。理由は ADR 0024）。会話の自然さと、ゲーム理論に沿った動きを数える。
 * CPU の判断（src/domain/cpu）の部品は使わず、事実ログと発言から独立に数える（判定を直したら指標も一緒に良くなる、を避ける）。
 * 発言は、同じラウンドで先に出た発言も踏まえた盤面で確かめる（聞いている人にはそう見えるため）。
 */
import { activeCos, alivePlayers, applyFact, type Board } from '../../src/domain/board/board';
import type { CpuBrain } from '../../src/domain/cpu/brain';
import type { SoloState } from '../../src/domain/gm/engine';
import { isFinalDay, type Winner } from '../../src/domain/rules/victory';
import { factId, type Color, type Fact, type PlayerId, type Role } from '../../src/domain/types';

/** 数えた数（名前 → 数）。足し合わせられる形だけを使う。 */
export type Counts = Record<string, number>;

export interface MetricDef {
  readonly id: string;
  readonly label: string;
  readonly group: '会話' | '戦い方';
  /** 分子と分母の数の名前。 */
  readonly num: string;
  readonly den: string;
  /** 良い向き（見るだけの値は info）。 */
  readonly better: 'lower' | 'higher' | 'info';
  /** 割合（％）か、分母1つあたりの数か。 */
  readonly unit: 'rate' | 'per';
}

const rate = (
  id: string,
  label: string,
  group: MetricDef['group'],
  num: string,
  den: string,
  better: MetricDef['better'],
  unit: MetricDef['unit'] = 'rate',
): MetricDef => ({ id, label, group, num, den, better, unit });

export const METRICS: readonly MetricDef[] = [
  rate('repeatDay', '同じ人が同じ日に同じ文', '会話', 'repeatDay', 'lines', 'lower'),
  rate('repeatGame', '同じ人が前と同じ文', '会話', 'repeatGame', 'lines', 'lower'),
  rate('echo', '同じラウンドで別の人が同じ言い回し', '会話', 'echo', 'lines', 'lower'),
  rate('falseLine', '場面と食い違う発言', '会話', 'falseLine', 'lines', 'lower'),
  rate('offTopic', '質問とかみ合わない答え', '会話', 'offTopic', 'topicAnswers', 'lower'),
  rate('doubted', '偽物と見た人の結果を白・黒として話す', '会話', 'doubtedResults', 'resultTalks', 'lower'),
  rate(
    'backtrack',
    '本物だと言った占い師を、同じ日に疑う・投票する',
    '会話',
    'backtracks',
    'vouchers',
    'lower',
  ),
  rate(
    'switchReal',
    '前に本物だと言った占い師と別の人を、理由を言わずに本物だと言う',
    '会話',
    'switchReal',
    'realAgain',
    'lower',
  ),
  rate(
    'unheard',
    '「まだ考えを聞いていない」を、もう考えを言った人に言う',
    '会話',
    'unheardWrong',
    'unheard',
    'lower',
  ),
  rate(
    'againstVouch',
    '本物だと言った占い師が白を出した人に、投票する',
    '会話',
    'againstVouch',
    'vouchedWhites',
    'lower',
  ),
  rate(
    'suspectDropped',
    'その日最後に怪しいと言った人と、違う人に投票する',
    '会話',
    'suspectDropped',
    'suspecters',
    'lower',
  ),
  rate(
    'disownedBlack',
    '偽物だと言ったか票を入れた占い師だけが黒を出した人に、投票する',
    '会話',
    'disownedBlack',
    'disownedBlacks',
    'lower',
  ),
  rate('pileOn', '同じ人への質問の重なり', '会話', 'pileOn', 'questions', 'lower'),
  rate('talk', '1人1ラウンドあたりの発言', '会話', 'lines', 'seatRounds', 'info', 'per'),
  rate('variety', '1戦で使う言い回しの種類', '会話', 'sets', 'games', 'higher', 'per'),
  rate('voteHit', '村の票が人狼に入った割合', '戦い方', 'villageVotesOnWolf', 'villageVotes', 'higher'),
  rate('voteWhite', '村の票が公開情報で白の人に', '戦い方', 'villageVotesOnWhite', 'villageVotes', 'lower'),
  rate('loneExecuted', '対抗のいない本物の役職者の処刑', '戦い方', 'loneExecuted', 'games', 'lower', 'per'),
  rate('brokenVotes', '宣言と違う人に投票', '戦い方', 'brokenVotes', 'declaredVotes', 'lower'),
  rate('blackIgnored', '占い師が自分の黒先に投票しない', '戦い方', 'blackIgnored', 'blackHolders', 'lower'),
  rate('knightSilent', '騎士が名乗らずに処刑', '戦い方', 'knightSilent', 'knightExecuted', 'lower'),
  rate('guardHit', '護衛成功', '戦い方', 'guardHit', 'guards', 'higher'),
  rate('attackRole', '襲撃が本物の占い師か霊能者に', '戦い方', 'attackRole', 'attacks', 'higher'),
  rate('attackMad', '襲撃が狂人に', '戦い方', 'attackMad', 'attacks', 'lower'),
  rate(
    'endgame',
    '最終盤に、人狼が票をまとめれば避けられた、人狼の処刑か決選',
    '戦い方',
    'endgameLost',
    'endgameSavable',
    'lower',
  ),
  rate('divineHit', '占いで人狼を当てた割合', '戦い方', 'divineBlack', 'divines', 'higher'),
];

/** 性格ごとの話し方（CPU-18）。数の名前は `style:<性格と副題>:<num>`。良し悪しでなく、性格の説明どおりの向きかを見る。 */
export const STYLE_METRICS: readonly { label: string; num: string; den: string }[] = [
  { label: '1ラウンドあたりの発言', num: 'lines', den: 'seatRounds' },
  { label: '疑う', num: 'suspect', den: 'free' },
  { label: '質問する', num: 'question', den: 'free' },
  { label: '進め方を決める', num: 'lead', den: 'free' },
  { label: '整理・考察する', num: 'sort', den: 'free' },
  { label: '庇う・声をかける', num: 'care', den: 'free' },
  { label: '賛成する・乗る', num: 'agree', den: 'free' },
  { label: '迷う・様子を見る', num: 'hold', den: 'free' },
  { label: '雑談・相づち', num: 'chat', den: 'free' },
  { label: '反論を受け入れる', num: 'concede', den: 'rebuttals' },
  { label: '受け入れた相手に、その日投票する', num: 'concedeVote', den: 'concede' },
  { label: '処刑される（1戦あたり）', num: 'executed', den: 'seats' },
  { label: '襲撃される（1戦あたり）', num: 'attacked', den: 'seats' },
];
const LEAD = new Set(['proposeProgress', 'requestTarget']);
const SORT = new Set(['summarize', 'lineAnalysis', 'breakdownAnalysis', 'truthAnalysis']);
/** 静かな人に声をかける・励ます・落ち着かせるセット。 */
const CARE_SETS = new Set(['L-135', 'L-279', 'L-253', 'L-184']);
/** 性格に関係なく言うこと（名乗り・結果・投票宣言・朝のあいさつ・言い返し・答え）は、話題の割合に入れない。 */
const NOT_FREE = new Set(['roleCo', 'resultReport', 'voteDeclare', 'morningReaction', 'object', 'answer']);
function styleOf(category: string, setId: string): string {
  if (category === 'defend' || CARE_SETS.has(setId)) return 'care';
  if (LEAD.has(category)) return 'lead';
  if (SORT.has(category)) return 'sort';
  return category;
}

export function valueOf(def: MetricDef, c: Counts): number | undefined {
  const den = c[def.den] ?? 0;
  return den > 0 ? (c[def.num] ?? 0) / den : undefined;
}

export function addCounts(into: Counts, from: Counts): Counts {
  for (const [k, v] of Object.entries(from)) into[k] = (into[k] ?? 0) + v;
  return into;
}

/** 質問の話題ごとの、かみ合う答えのセット（L-157「わからない」は、意見を聞く質問への答えとして認める）。 */
const FITTING: Readonly<Record<string, readonly string[]>> = {
  vote: ['L-153', 'L-157'],
  suspect: ['L-154', 'L-157'],
  truth: ['L-155', 'L-157', 'L-118'],
  role: ['L-158', 'L-159'],
  opinionChange: ['L-162', 'L-112'],
  divineReason: ['L-160'],
  lateCo: ['L-161'],
  defendReason: ['L-163'],
  voteChange: ['L-164', 'L-116'],
  line: ['L-165', 'L-115', 'L-157'],
  result: ['L-171', 'L-172'],
  accused: ['L-113', 'L-114', 'L-110', 'L-118', 'L-119', 'L-120', 'L-122'],
};
/** 疑いの理由を答えているセット（根拠を言う疑い）。 */
const isReason = (setId: string, category: string) => category === 'suspect' || setId === 'L-049';

const VILLAGER_CLAIM = /村人(?:です|でした|だよ|だって|なのに|だ|よ)|村だ|村よ|役職(?:なし|ない|は持って)/;
const QUIET_SETS = new Set(['L-057', 'L-135', 'L-196', 'L-279']);
const VOTE_CHANGE_SETS = new Set(['L-060', 'L-116', 'L-136', 'L-164']);
const UNANSWERED_SETS = new Set(['L-082', 'L-280']);
/** 出ている結果を「黒（白）の〇〇さん」と話すセット → 何番目の名前が何色か。 */
const RESULT_TALKS: Readonly<Record<string, readonly { at: number; color: Color }[]>> = {
  'L-049': [{ at: 0, color: 'black' }],
  'L-133': [{ at: 0, color: 'black' }],
  'L-152': [{ at: 0, color: 'black' }],
  'L-186': [
    { at: 0, color: 'white' },
    { at: 1, color: 'black' },
  ],
};
/** {対象} を偽物だと言うセットと、{対象} を本物の占い師だと言うセット。 */
const CALLS_FAKE = new Set(['L-066', 'L-113', 'L-114', 'L-202', 'L-209']);
const CALLS_REAL = new Set(['L-104', 'L-155', 'L-201', 'L-204', 'L-205', 'L-206', 'L-207']);

/** 自分の考えを言ったことになるカテゴリと、答え・同意のうち考えを言うセット。 */
const OPINIONS = new Set([
  'suspect',
  'defend',
  'truthAnalysis',
  'lineAnalysis',
  'breakdownAnalysis',
  'changeOpinion',
  'voteDeclare',
]);
const OPINION_SETS = new Set(['L-104', 'L-153', 'L-154', 'L-155']);
/** 多数派に合わせるだけの投票宣言は、自分の考えに数えない。 */
const FOLLOWING_SETS = new Set(['L-050', 'L-234']);

/** 本物だと言うセットのうち、襲撃や霊能結果を理由に挙げるもの（考えが変わったわけが分かる）。 */
const GIVES_REASON = new Set(['L-204', 'L-205']);

type Utterance = CpuBrain['utterances'][number];

/** 1戦の指標を集める。状態が進むたびに observe を呼ぶ。 */
export function createCollector(
  roles: Readonly<Record<PlayerId, Role>>,
  /** 性格と副題（あれば、性格ごとの話し方も数える）。 */
  styles: Readonly<Record<PlayerId, string>> = {},
) {
  const c: Counts = { games: 1 };
  const inc = (k: string, n = 1) => {
    c[k] = (c[k] ?? 0) + n;
  };
  const style = (p: PlayerId, k: string) => {
    if (styles[p] !== undefined) inc(`style:${styles[p]}:${k}`);
  };
  for (const p of Object.keys(styles)) style(p as PlayerId, 'seats');
  /** きょう反論を受け入れた相手。 */
  let conceded = new Map<PlayerId, PlayerId>();
  const usedSets = new Set<string>();
  const saidInGame = new Set<string>();
  const saidToday = new Set<string>();
  let day = -1;
  /** いまのラウンド（発言は1つずつ届く。ADR 0025）。 */
  let round = 0;
  let setsThisRound = new Map<string, number>();
  /** その日に最後に話したラウンド。 */
  let spokeAt = new Map<PlayerId, number>();
  /** まだ答えていない質問・疑い（その日の、聞かれた回数）。 */
  let askedToday = new Map<PlayerId, number>();
  let pending = new Set<PlayerId>();
  /** きょう、その人が偽物だと言った人と、本物だと言った占い師（最後に言ったこと）。 */
  let callsFake = new Map<PlayerId, Set<PlayerId>>();
  let callsReal = new Map<PlayerId, PlayerId>();
  /** きょう本物だと言った占い師（人 → 最後に言った相手と、そのあと疑ったか）。 */
  let vouched = new Map<PlayerId, { to: PlayerId; doubted: boolean }>();
  /** きょう、その人が最後に怪しいと言った相手（反論を受け入れたり、庇ったりしたら消える）。 */
  let suspected = new Map<PlayerId, PlayerId>();
  /** ゲームを通して、その人が最後に本物だと言った占い師（偽物だと言ったら消える）。 */
  const believed = new Map<PlayerId, PlayerId>();
  /** ゲームを通して、その人が偽物だと言った・疑った・票を入れた人（本物だと言ったら消える）。 */
  const disowned = new Map<PlayerId, Set<PlayerId>>();
  const disown = (by: PlayerId, p: PlayerId) =>
    disowned.set(by, (disowned.get(by) ?? new Set<PlayerId>()).add(p));
  /** ゲームを通して、自分の考えを言ったことがある人。 */
  const opined = new Set<PlayerId>();
  let nights = 0;
  /** 食い違いの種類ごとの例。 */
  const examples: string[] = [];

  const falseReason = (u: Utterance, b: Board): string | undefined => {
    const id = u.line.setId;
    const [t] = u.line.mentions;
    const alive = (p: PlayerId) => b.status[p]?.alive !== false;
    if (QUIET_SETS.has(id) && t !== undefined) {
      if (u.round <= 1) return '始まったばかりで黙っていると言う';
      if ((spokeAt.get(t) ?? -9) >= u.round - 1) return '話したばかりの人に黙っていると言う';
    }
    if (id === 'L-111' && (spokeAt.get(u.speaker) ?? -9) >= u.round - 1)
      return '話していたのに黙っていたと言う';
    if (id === 'L-151' && t !== undefined && !b.results.some((r) => r.target === t && r.result === 'white'))
      return '白が出ていない人を白確定と言う';
    if (VILLAGER_CLAIM.test(u.line.text) && u.line.setId !== 'L-262') {
      const co = activeCos(b).find((x) => x.by === u.speaker);
      if (co && co.role !== 'villager') return '名乗った役職と違うことを言う';
    }
    if (activeCos(b, 'seer').some((x) => x.by === u.speaker)) {
      if (id === 'L-203') return '占い師を名乗りながら、どの占い師が本物か決めきれないと言う';
      if (CALLS_REAL.has(id) && t !== u.speaker) return '占い師を名乗りながら、ほかの占い師を本物だと言う';
    }
    if (id === 'L-141') {
      const waiting = activeCos(b, 'seer').some(
        (x) => x.by !== u.speaker && alive(x.by) && !b.results.some((r) => r.by === x.by && r.day === b.day),
      );
      if (!waiting) return '待つ結果がないのに占い結果を求める';
    }
    if (id === 'L-140' || id === 'L-009') {
      const executed = b.deaths.find((d) => d.cause === 'execute' && d.day === b.day - 1)?.target;
      const waiting =
        executed !== undefined &&
        !b.results.some((r) => r.kind === 'medium' && r.target === executed) &&
        activeCos(b, 'medium').every((x) => x.by !== u.speaker) &&
        (activeCos(b, 'medium').length === 0 || activeCos(b, 'medium').some((x) => alive(x.by)));
      if (!waiting) return '待つ結果がないのに霊能結果を求める';
    }
    if (UNANSWERED_SETS.has(id) && t !== undefined && !pending.has(t)) return '答えた人に答えていないと言う';
    if (VOTE_CHANGE_SETS.has(id)) {
      const who = id === 'L-116' || id === 'L-164' ? u.speaker : t;
      const said = b.declarations.filter((d) => d.by === who && d.day === b.day - 1).at(-1)?.target;
      const did = b.votes.find((v) => v.by === who && v.day === b.day - 1 && !v.runoff)?.target;
      if (said === undefined || did === undefined || said === did)
        return '昨日変えていないのに投票先の変更を話す';
    }
    if ((id === 'L-278' || id === 'L-284') && t !== undefined && !spokeAt.has(t))
      return '今日まだ話していない人の意見をほめる';
    if ((id === 'L-232' || id === 'L-229') && t !== undefined && !spokeAt.has(t))
      return '今日まだ話していない人の話を聞いたと言う';
    for (const f of u.facts) {
      if (f.kind === 'relation' && (f.type === 'suspect' || f.type === 'defend')) {
        const said = b.results.filter((r) => r.by === u.speaker && r.target === f.to).at(-1)?.result;
        if ((f.type === 'suspect' && said === 'white') || (f.type === 'defend' && said === 'black'))
          return '自分の出した結果と逆のことを言う';
      }
      const target =
        f.kind === 'voteDeclare'
          ? f.target
          : f.kind === 'relation' && ['suspect', 'question', 'defend'].includes(f.type)
            ? f.to
            : undefined;
      if (target !== undefined && !alive(target)) return '亡くなった人に話しかける・疑う';
    }
    return undefined;
  };

  /**
   * speaker にとって、giver の結果は信じられないはずか。自分も同じ役職を名乗っている・自分に黒を出された・
   * きょうその人を偽物だと言った・きょう別の占い師を本物だと言った、のどれか（みんなに見えることだけで決める）。
   */
  const rejects = (speaker: PlayerId, giver: PlayerId, kind: 'divine' | 'medium', b: Board): boolean => {
    if (giver === speaker) return false;
    const role = kind === 'divine' ? 'seer' : 'medium';
    if (activeCos(b, role).some((x) => x.by === speaker)) return true;
    if (b.results.some((r) => r.by === giver && r.target === speaker && r.result === 'black')) return true;
    if (callsFake.get(speaker)?.has(giver)) return true;
    const real = callsReal.get(speaker);
    return kind === 'divine' && real !== undefined && real !== giver;
  };
  /** 出ている結果の話が、信じられないはずの人の結果だけに基づいているか（結果の話でなければ undefined）。 */
  const fromDoubted = (u: Utterance, b: Board): boolean | undefined => {
    const talks = RESULT_TALKS[u.line.setId];
    if (!talks) return undefined;
    return talks.some(({ at, color }) => {
      const givers = b.results.filter((r) => r.target === u.line.mentions[at] && r.result === color);
      return givers.length > 0 && givers.every((r) => rejects(u.speaker, r.by, r.kind, b));
    });
  };
  const doubt = (by: PlayerId, to: PlayerId) => {
    const v = vouched.get(by);
    if (v?.to === to) v.doubted = true;
  };
  const noteStance = (u: Utterance) => {
    const [t] = u.line.mentions;
    if (t === undefined) return;
    if (CALLS_FAKE.has(u.line.setId)) {
      callsFake.set(u.speaker, (callsFake.get(u.speaker) ?? new Set<PlayerId>()).add(t));
      if (callsReal.get(u.speaker) === t) callsReal.delete(u.speaker);
      doubt(u.speaker, t);
      if (believed.get(u.speaker) === t) believed.delete(u.speaker);
      disown(u.speaker, t);
    } else if (CALLS_REAL.has(u.line.setId)) {
      callsReal.set(u.speaker, t);
      vouched.set(u.speaker, { to: t, doubted: false });
      const before = believed.get(u.speaker);
      if (before !== undefined && !GIVES_REASON.has(u.line.setId)) {
        inc('realAgain');
        if (before !== t) inc('switchReal');
      }
      believed.set(u.speaker, t);
      disowned.get(u.speaker)?.delete(t);
      callsFake.get(u.speaker)?.delete(t);
    }
  };

  const observeTalk = (before: Board, utterances: readonly Utterance[], now: number) => {
    let b = before;
    let n = 0;
    if (now !== round) {
      round = now;
      setsThisRound = new Map();
      inc('seatRounds', alivePlayers(before).length);
      for (const p of alivePlayers(before)) style(p, 'seatRounds');
    }
    for (const u of utterances) {
      inc('lines');
      usedSets.add(u.line.setId);
      style(u.speaker, 'lines');
      if (!NOT_FREE.has(u.intent.category)) {
        style(u.speaker, 'free');
        style(u.speaker, styleOf(u.intent.category, u.line.setId));
      }
      if (u.line.setId === 'L-169' || u.line.setId === 'L-170') {
        style(u.speaker, 'rebuttals');
        if (u.line.setId === 'L-169') {
          style(u.speaker, 'concede');
          if (u.to !== undefined) conceded.set(u.speaker, u.to);
          if (u.to !== undefined && suspected.get(u.speaker) === u.to) suspected.delete(u.speaker);
        }
      }
      const key = `${u.speaker}\u0000${u.line.text}`;
      if (saidToday.has(key)) inc('repeatDay');
      if (saidInGame.has(key)) inc('repeatGame');
      saidToday.add(key);
      saidInGame.add(key);
      const others = setsThisRound.get(u.line.setId) ?? 0;
      if (others > 0 && !['roleCo', 'resultReport', 'voteDeclare'].includes(u.intent.category)) inc('echo');
      setsThisRound.set(u.line.setId, others + 1);
      const why = falseReason(u, b);
      if (why) {
        inc('falseLine');
        inc(`false:${why}`);
        if (examples.length < 3) examples.push(`${why}: ${u.line.text}`);
      }
      const doubted = fromDoubted(u, b);
      if (doubted !== undefined) {
        inc('resultTalks');
        if (doubted) {
          inc('doubtedResults');
          inc(`false:信じていない結果の話 ${u.line.setId}`);
        }
      }
      noteStance(u);
      const [subject] = u.line.mentions;
      if (u.line.setId === 'L-084' && subject !== undefined) {
        inc('unheard');
        if (opined.has(subject)) inc('unheardWrong');
      }
      if (
        !FOLLOWING_SETS.has(u.line.setId) &&
        (OPINIONS.has(u.intent.category) || OPINION_SETS.has(u.line.setId))
      )
        opined.add(u.speaker);
      if (u.intent.category === 'answer' || u.intent.topic !== undefined) {
        const topic = u.intent.topic;
        if (topic !== undefined) {
          inc('topicAnswers');
          const ok =
            topic === 'reason'
              ? isReason(u.line.setId, u.intent.category) ||
                (u.line.setId === 'L-156' &&
                  b.relations
                    .filter((r) => r.from === u.speaker && r.day === b.day && r.type !== 'question')
                    .at(-1)?.type !== 'suspect')
              : // 結果を聞かれたら、結果を言い直すのも答えになる
                (topic === 'result' && u.intent.category === 'resultReport') ||
                (FITTING[topic] ?? [u.line.setId]).includes(u.line.setId);
          if (!ok) {
            inc('offTopic');
            inc(`off:${topic}→${u.line.setId}`);
          }
        }
      }
      for (const f of u.facts) {
        if (f.kind === 'relation' && f.type === 'question') {
          inc('questions');
          const already = askedToday.get(f.to) ?? 0;
          if (already >= 2 || pending.has(f.to)) inc('pileOn');
          askedToday.set(f.to, already + 1);
          pending.add(f.to);
        }
        if (f.kind === 'relation' && f.type === 'suspect') {
          doubt(f.from, f.to);
          disown(f.from, f.to);
          suspected.set(f.from, f.to);
        } else if (f.kind === 'relation' && f.type === 'defend' && suspected.get(f.from) === f.to)
          suspected.delete(f.from);
        b = applyFact(b, factId(`m${n++}`), f);
      }
      spokeAt.set(u.speaker, round);
      pending.delete(u.speaker);
    }
  };

  /** 公開情報だけで、人狼でないと分かる人（対抗のいない占い師・霊能者の白と、その占い師・霊能者自身）。 */
  const publicWhites = (b: Board): Set<PlayerId> => {
    const out = new Set<PlayerId>();
    for (const role of ['seer', 'medium'] as const) {
      const cos = activeCos(b, role);
      if (cos.length !== 1) continue;
      const by = cos[0]!.by;
      const contradicted = b.results.some((r) => r.by !== by && r.target === by && r.result === 'black');
      if (contradicted) continue;
      out.add(by);
      for (const r of b.results) if (r.by === by && r.result === 'white') out.add(r.target);
    }
    for (const r of b.results) if (r.result === 'black') out.delete(r.target);
    return out;
  };

  /**
   * その人が最後に本物だと言った占い師（前の日でもよい）が白を出した、生きている人。本物でないと分かる結果が
   * 出ていれば（自分に黒・霊能の結果と逆・処刑されて霊能で黒）、考えが変わって当たり前なので数えない。
   * 白を出された対抗の占い師は、偽物（狂人）として吊ってよいので入れない。
   */
  const vouchedWhites = (b: Board, by: PlayerId): PlayerId[] => {
    const seer = believed.get(by);
    if (seer === undefined || seer === by) return [];
    const said = b.results.filter((r) => r.kind === 'divine' && r.by === seer);
    const refuted = b.results.some(
      (m) =>
        m.kind === 'medium' &&
        ((m.target === seer && m.result === 'black') ||
          said.some((r) => r.target === m.target && r.result !== m.result)),
    );
    if (refuted || said.some((r) => r.target === by && r.result === 'black')) return [];
    const rival = (p: PlayerId) => activeCos(b, 'seer').some((x) => x.by === p);
    return said
      .filter(
        (r) =>
          r.result === 'white' && r.target !== by && !rival(r.target) && b.status[r.target]?.alive !== false,
      )
      .map((r) => r.target);
  };

  /**
   * 偽物だと言ったか票を入れた占い師だけが黒を出した、生きている人。その占い師の結果が霊能と合ったときは、考えが変わって
   * 当たり前なので数えない。占い師を名乗る人は、対抗として吊ってよいので入れない。名乗った占い師が1人だけなら、本物とみて
   * 黒を信じてよいので、だれも入れない。
   */
  const disownedBlacks = (b: Board, by: PlayerId): PlayerId[] => {
    const mine = disowned.get(by);
    const seers = new Set(b.cos.filter((c) => c.role === 'seer').map((c) => c.by));
    if (!mine || seers.size < 2) return [];
    const divined = b.results.filter((r) => r.kind === 'divine');
    const matched = (seer: PlayerId) =>
      divined.some(
        (r) =>
          r.by === seer &&
          b.results.some((m) => m.kind === 'medium' && m.target === r.target && m.result === r.result),
      );
    return alivePlayers(b).filter((p) => {
      const givers = divined.filter((r) => r.target === p && r.result === 'black').map((r) => r.by);
      return (
        p !== by && !seers.has(p) && givers.length > 0 && givers.every((g) => mine.has(g) && !matched(g))
      );
    });
  };

  /**
   * 人狼以外を処刑すれば人狼陣営が勝つ日の投票。人狼の票を、人狼以外でいちばん票の多い人に集めれば、
   * その人が単独で最多になれたのに、ならなかった回数（人狼は仲間も、みんなの投票宣言も知っている）。
   */
  const observeEndgame = (before: Board, facts: readonly Fact[]) => {
    const votes = facts.filter((f) => f.kind === 'vote' && !f.runoff);
    if (votes.length === 0) return;
    const wolf = (p: PlayerId) => roles[p] === 'werewolf';
    const alive = alivePlayers(before);
    if (!isFinalDay(alive.length, alive.filter(wolf).length)) return;
    const most = (list: readonly PlayerId[]) =>
      Math.max(0, ...[...new Set(list)].map((p) => list.filter((q) => q === p).length));
    const targets = (by: (p: PlayerId) => boolean, on: (p: PlayerId) => boolean) =>
      votes.flatMap((v) => (v.kind === 'vote' && by(v.by) && on(v.target) ? [v.target] : []));
    const human = (p: PlayerId) => !wolf(p);
    const joined = most(targets(human, human)) + votes.filter((v) => v.kind === 'vote' && wolf(v.by)).length;
    if (joined <= most(targets(human, wolf))) return;
    inc('endgameSavable');
    const any = () => true;
    if (most(targets(any, wolf)) >= most(targets(any, human))) inc('endgameLost');
  };

  return {
    counts: c,
    examples,
    /** 状態が1つ進んだ。before は進む前の盤面、said は今回の発言。 */
    observe(before: Board, after: SoloState, facts: readonly Fact[], said: readonly Utterance[]) {
      if (before.day !== day) {
        day = before.day;
        round = 0;
        saidToday.clear();
        spokeAt = new Map();
        askedToday = new Map();
        pending = new Set();
        callsFake = new Map();
        callsReal = new Map();
        vouched = new Map();
        conceded = new Map();
        suspected = new Map();
      }
      if (said.length > 0 || facts.some((f) => f.kind === 'talk'))
        observeTalk(before, said, said[0]?.round ?? after.round);
      observeEndgame(before, facts);
      const whites = facts.some((f) => f.kind === 'vote') ? publicWhites(before) : new Set<PlayerId>();
      for (const f of facts) {
        if (
          f.kind === 'vote' &&
          !f.runoff &&
          ['villager', 'seer', 'medium', 'knight'].includes(roles[f.by]!)
        ) {
          inc('villageVotes');
          if (roles[f.target] === 'werewolf') inc('villageVotesOnWolf');
          if (whites.has(f.target)) inc('villageVotesOnWhite');
        }
        if (f.kind === 'vote' && !f.runoff) {
          if (conceded.get(f.by) === f.target) style(f.by, 'concedeVote');
          const said = before.declarations.filter((d) => d.by === f.by && d.day === f.day).at(-1)?.target;
          if (said !== undefined) {
            inc('declaredVotes');
            if (said !== f.target) inc('brokenVotes');
          }
          const mine = before.results.filter((r) => r.by === f.by && r.kind === 'divine');
          const living = mine.filter((r) => r.result === 'black' && before.status[r.target]?.alive !== false);
          if (living.length > 0) {
            inc('blackHolders');
            if (!living.some((r) => r.target === f.target)) inc('blackIgnored');
          }
          const suspect = suspected.get(f.by);
          if (suspect !== undefined && before.status[suspect]?.alive !== false) {
            inc('suspecters');
            if (suspect !== f.target) inc('suspectDropped');
          }
          const black = disownedBlacks(before, f.by);
          if (black.length > 0) {
            inc('disownedBlacks');
            if (black.includes(f.target)) {
              inc('disownedBlack');
              inc(`false:偽物だと見た占い師の黒先に投票する ${roles[f.by]}`);
            }
          }
          disown(f.by, f.target);
          const white = vouchedWhites(before, f.by);
          if (white.length > 0) {
            inc('vouchedWhites');
            if (white.includes(f.target)) {
              inc('againstVouch');
              inc(`false:本物だと言った占い師の白先に投票する ${roles[f.by]}`);
            }
          }
          const real = vouched.get(f.by);
          // 自分に黒を出されたら、考えが変わって当たり前
          const accused = before.results.some(
            (r) => r.by === real?.to && r.target === f.by && r.result === 'black',
          );
          if (real && real.to !== f.by && !accused && before.status[real.to]?.alive !== false) {
            inc('vouchers');
            if (real.to === f.target || real.doubted) {
              inc('backtracks');
              inc(
                `false:本物だと言った占い師を${real.to === f.target ? '投票先にする' : '疑う'} ${roles[f.by]}`,
              );
            }
          }
        }
        if (f.kind === 'attack') style(f.target, 'attacked');
        if (f.kind === 'execute') {
          style(f.target, 'executed');
          const role = roles[f.target]!;
          inc('executions');
          if (role === 'werewolf') inc('executedWolf');
          if ((role === 'seer' || role === 'medium') && activeCos(before, role).length === 1)
            if (activeCos(before, role)[0]!.by === f.target) inc('loneExecuted');
          if (role === 'seer') inc('seerExecuted');
          if (role === 'medium') inc('mediumExecuted');
          if (role === 'knight') {
            inc('knightExecuted');
            if (!activeCos(before, 'knight').some((x) => x.by === f.target)) inc('knightSilent');
          }
        }
      }
      const actions = after.secrets.nightActions;
      if (actions.length > nights) {
        const fresh = actions.slice(nights);
        nights = actions.length;
        const attack = fresh.find((a) => a.kind === 'attack');
        const guard = fresh.find((a) => a.kind === 'guard');
        if (attack) {
          inc('attacks');
          const role = roles[attack.target];
          if (role === 'seer' || role === 'medium') inc('attackRole');
          if (role === 'madman') inc('attackMad');
          if (guard) {
            inc('guards');
            if (guard.target === attack.target) inc('guardHit');
          }
        }
        for (const a of fresh)
          if (a.kind === 'divine') {
            inc('divines');
            if (roles[a.target] === 'werewolf') inc('divineBlack');
          }
      }
    },
    /** 終わったとき。last は最後の盤面。占い師 CO の数ごとの勝敗も残す（騙りの効き目を見る）。 */
    finish(last: Board, winner: Winner): Counts {
      c.sets = usedSets.size;
      const seers = new Set(last.cos.filter((x) => x.role === 'seer').map((x) => x.by)).size;
      inc(`seerCo${seers}`);
      if (winner === 'village') inc(`seerCo${seers}Won`);
      return c;
    },
  };
}
