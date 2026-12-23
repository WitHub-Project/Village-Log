import { signal, type ReadonlySignal, type Signal } from '@preact/signals';
import type { Difficulty } from '@domain/content';
import {
  awaiting,
  startSolo,
  type Awaiting,
  type SaidFact,
  type SoloCommand,
  type SoloState,
} from '@domain/gm/engine';
import { alivePlayers, buildBoard } from '@domain/board/board';
import {
  actorOf,
  type FactEntry,
  type FactId,
  type GameId,
  type Knowledge,
  type PlayerId,
  type Regulation,
  type Role,
} from '@domain/types';
import type { QuestionTopic } from '@domain/cpu/intent';
import type { Understanding } from '@domain/utterance/understand';
import { createRng } from '@workers/rng';
import type { CpuStepResult, CpuUtteranceOut, CpuWorkerSetup, SoloStateData } from '@workers/cpu.worker';
import { finishGame, recordFacts, startGame, type GameVersions } from '@storage/games';
import type { SecretVault } from '@storage/secret-vault';
import type { VillageLogDb } from '@storage/schema';
import { recordSoloGame } from '../stats/solo-stats';
import { LINE_INTERVAL_MS, pauseAfter } from './pace';

/**
 * app/solo（APP-02。設計 5.2、DEC-06、ADR 0009）。1つのソロのゲームの進行をまとめる。
 * - GM の秘匿状態（本当の役職・CPU の知識・夜の行動・シード）の正本はこの中だけに持ち、画面には公開の状態だけを Signals で渡す
 * - 保存は事実（公開）を facts に、秘匿状態を SecretVault に。終わったら公開して戦績を更新する
 * - CPU の判断は cpu Worker（1手を進めて次の状態を返す）。議論中は次の1発言を先読みし、あなたが話したら捨てる
 */
export interface CpuPort {
  init(setup: CpuWorkerSetup): Promise<void>;
  step(data: SoloStateData, command: SoloCommand): Promise<CpuStepResult>;
  prefetch(data: SoloStateData): Promise<boolean>;
  discard(): Promise<void>;
  /** 人狼の CPU の襲撃の希望（UI-06）。 */
  mateWishes(
    data: SoloStateData,
    candidates: readonly PlayerId[],
  ): Promise<Readonly<Record<PlayerId, PlayerId>>>;
}

export interface SoloDeps {
  readonly db: VillageLogDb;
  readonly vault: SecretVault;
  readonly cpu: CpuPort;
  readonly versions: GameVersions;
  /** いまの時刻（エポックミリ秒）。 */
  readonly now: () => number;
  /** 1つの操作で CPU が続けて話すときに、1件ずつ出す間（みんなへの質問の答えなど。長さは pace.ts。テストでは 0）。 */
  readonly wait?: (ms: number) => Promise<void>;
  readonly lineIntervalMs?: number;
  /** 自由入力の分類と抽出（brain Worker の understand）。なければ自由入力は使えない。 */
  readonly understand?: (req: {
    readonly text: string;
    readonly speaker: PlayerId;
    readonly day: number;
    readonly lastSpeaker?: PlayerId;
  }) => Promise<Understanding>;
}

/** 自由入力の結果。確信度の低い事実は確認してから足す（confirm で言い直すか、say で足す）。 */
export interface FreeTextResult {
  readonly understanding: Understanding;
  /** 足した事実（確定のもの）。 */
  readonly said: readonly SaidFact[];
  /** 確認待ちの事実（「〇〇さんへの疑いですか？」）。 */
  readonly pending: readonly SaidFact[];
  /** 足した事実の id（訂正に使う）。 */
  readonly ids: readonly FactId[];
}

export interface NewSoloGame {
  readonly id: GameId;
  readonly regulation: Regulation;
  readonly difficulty: Difficulty;
  /** 席順の名前（先頭があなた）。 */
  readonly names: readonly string[];
  readonly seed: number;
  readonly rounds?: number;
  readonly yourRole?: Role;
  /** 対戦か練習（練習は推理を見ながら。既定は対戦）。 */
  readonly mode?: 'battle' | 'practice';
  readonly cpu: Omit<CpuWorkerSetup, 'names' | 'difficulty'>;
}

export interface PublicPlayer {
  readonly id: PlayerId;
  readonly name: string;
  readonly alive: boolean;
  readonly you: boolean;
}

/** 画面に渡す公開の状態（秘匿状態を含まない。あなたが知っていることだけ）。 */
export interface SoloView {
  readonly gameId: GameId;
  readonly day: number;
  readonly phase: SoloState['clock']['phase'];
  readonly round: number;
  readonly rounds: number;
  readonly players: readonly PublicPlayer[];
  readonly you: PlayerId;
  readonly yourRole: Role;
  /** あなたの知識（占い結果・仲間など）。 */
  readonly yourKnowledge: Knowledge;
  /** 公開の事実ログ。 */
  readonly log: readonly FactEntry[];
  readonly utterances: readonly CpuUtteranceOut[];
  readonly awaiting: Awaiting;
  readonly busy: boolean;
  readonly winner?: 'village' | 'wolf';
  /** 終わったあとに公開する本当の役職。 */
  readonly revealedRoles?: Readonly<Record<PlayerId, Role>>;
}

const strip = ({ rng: _rng, ...data }: SoloState): SoloStateData => data;
const withRng = (data: SoloStateData): SoloState => ({ ...data, rng: createRng });
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class SoloSession {
  #state: SoloState;
  #saved = 0;
  #utterances: CpuUtteranceOut[] = [];
  #busy = false;
  #revealed: Readonly<Record<PlayerId, Role>> | undefined;
  readonly #view: Signal<SoloView>;
  readonly #names: Readonly<Record<PlayerId, string>>;

  private constructor(
    private readonly deps: SoloDeps,
    private readonly game: NewSoloGame,
    state: SoloState,
  ) {
    this.#state = state;
    this.#names = Object.fromEntries(state.players.map((p, i) => [p, game.names[i] ?? String(p)]));
    this.#view = signal<SoloView>(this.#publicView());
  }

  /** 新しいゲームを作り、保存して CPU を用意する。 */
  static async create(deps: SoloDeps, game: NewSoloGame): Promise<SoloSession> {
    const players = game.names.map((_, i) => `p${i + 1}` as PlayerId);
    const state = startSolo({
      players,
      you: players[0]!,
      regulation: game.regulation,
      seed: game.seed,
      rng: createRng,
      at: deps.now(),
      ...(game.rounds !== undefined ? { rounds: game.rounds } : {}),
      ...(game.yourRole ? { yourRole: game.yourRole } : {}),
    });
    const session = new SoloSession(deps, game, state);
    await startGame(
      deps.db,
      {
        id: game.id,
        pillar: 'solo',
        mode: game.mode ?? 'battle',
        regulation: game.regulation,
        you: state.you,
        difficulty: game.difficulty,
        startedAt: deps.now(),
      },
      players.map((id, i) => ({ id, name: game.names[i]!, seat: i })),
      deps.versions,
    );
    await deps.vault.ensureKey(game.id);
    await session.#saveSecrets();
    await deps.cpu.init({ ...game.cpu, difficulty: game.difficulty, names: session.#names });
    await session.#persist();
    session.#publish();
    return session;
  }

  /**
   * 保存したゲームを再開する（再読み込みのあと）。進行の状態まるごとを SecretVault から読む。
   * 状態が保存されていなければ undefined（再開できない）。
   */
  static async resume(deps: SoloDeps, game: NewSoloGame): Promise<SoloSession | undefined> {
    const data = await deps.vault.open<SoloStateData>(game.id, 'soloState');
    if (!data) return undefined;
    const session = new SoloSession(
      deps,
      game,
      // 発言を1つずつ進める前（エンジンの版1）の保存には、話した数がない
      withRng({ ...data, spoken: (data as Partial<SoloStateData>).spoken ?? 0 }),
    );
    await session.#reconcileFacts(data.log);
    const said = await deps.db.utterances.where('gameId').equals(game.id).toArray();
    session.#utterances = said
      .filter((u) => u.lineId !== undefined && u.speaker !== undefined)
      .sort((a, b) => a.at - b.at)
      .map((u) => ({
        speaker: u.speaker!,
        ...(u.to !== undefined ? { to: u.to } : {}),
        setId: '',
        lineId: u.lineId!,
        text: u.text ?? '',
        day: u.day,
        round: 0,
      }));
    await deps.cpu.init({ ...game.cpu, difficulty: game.difficulty, names: session.#names });
    session.#publish();
    return session;
  }

  /** 画面に渡す公開の状態。 */
  get view(): ReadonlySignal<SoloView> {
    return this.#view;
  }

  // ---- あなたの入力 ----

  /** 定型ボタン（事実をそのまま作る）。自由入力は brain で分類した事実を渡す。足した事実の id を返す（訂正に使う）。 */
  async say(facts: readonly SaidFact[]): Promise<FactId[]> {
    const before = this.#state.log.length;
    await this.#run({ type: 'say', facts }, { discardPrefetch: true });
    return this.#state.log
      .slice(before)
      .filter((e) => actorOf(e.fact) === this.#state.you)
      .map((e) => e.id);
  }
  /** 質問（質問された CPU がすぐ答える。UX-08）。 */
  ask(facts: readonly SaidFact[], to: readonly PlayerId[], topic?: QuestionTopic): Promise<void> {
    return this.#run({ type: 'ask', facts, to, ...(topic ? { topic } : {}) }, { discardPrefetch: true });
  }
  /** 訂正（あなたの直前の発言の事実を取り消す。UX-08）。 */
  retract(ids: readonly FactId[]): Promise<void> {
    return this.#run({ type: 'retract', ids }, { discardPrefetch: true });
  }
  /** 自由入力（brain で分類し、確定の事実を足す。確信度の低いものは確認待ちとして返す）。 */
  /** 自由入力・声（swipeTarget はスワイプした席。声で特定の人に質問するとき。仕様 6.3）。 */
  async sayText(text: string, opts: { readonly swipeTarget?: PlayerId } = {}): Promise<FreeTextResult> {
    if (!this.deps.understand) throw new Error('自由入力の分類がない');
    await this.deps.cpu.discard();
    const last = this.#utterances[this.#utterances.length - 1];
    const u = await this.deps.understand({
      text,
      speaker: this.#state.you,
      day: this.#state.clock.day,
      ...(last ? { lastSpeaker: last.speaker } : {}),
      ...(opts.swipeTarget ? { swipeTarget: opts.swipeTarget } : {}),
    });
    const said = u.facts
      .filter((f) => f.status === 'confirmed')
      .map((f) => ({ fact: f.fact, confidence: f.confidence }));
    const pending = u.facts
      .filter((f) => f.status === 'pending')
      .map((f) => ({ fact: f.fact, confidence: f.confidence }));
    const ids = said.length ? await this.say(said) : [];
    return { understanding: u, said, pending, ids };
  }

  /** CPU の発言を1つ進める。議論の終わりまで来ていれば投票へ。間を取るのは呼ぶ側（ADR 0025）。 */
  nextLine(): Promise<void> {
    return this.#run({ type: 'nextLine' });
  }
  toVote(): Promise<void> {
    return this.#run({ type: 'toVote' }, { discardPrefetch: true });
  }
  /** 投票の前に議論へ戻る（UX-12）。 */
  backToTalk(): Promise<void> {
    return this.#run({ type: 'backToTalk' });
  }
  vote(target: PlayerId): Promise<void> {
    return this.#run({ type: 'vote', target });
  }
  night(target: PlayerId): Promise<void> {
    return this.#run({ type: 'night', target });
  }

  /** あなたが人狼で襲撃先を選ぶとき、仲間の CPU の希望（それ以外は空）。 */
  async mateWishes(): Promise<Readonly<Record<PlayerId, PlayerId>>> {
    const w = awaiting(this.#state);
    if (w.kind !== 'night' || w.action !== 'attack') return {};
    return this.deps.cpu.mateWishes(strip(this.#state), w.candidates);
  }

  /** GM が自動で進める段階を、あなたの番か終わりまで進める。 */
  async advance(): Promise<void> {
    for (let guard = 0; guard < 200 && awaiting(this.#state).kind === 'auto'; guard++)
      await this.#run({ type: 'advance' }, { quiet: true });
    this.#publish();
    await this.#prefetch();
  }

  // ---- 内部 ----

  async #run(command: SoloCommand, opts: { discardPrefetch?: boolean; quiet?: boolean } = {}): Promise<void> {
    if (this.#busy) throw new Error('前の操作の途中');
    this.#busy = true;
    try {
      if (opts.discardPrefetch) await this.deps.cpu.discard();
      const result = await this.deps.cpu.step(strip(this.#state), command);
      const before = this.#state;
      this.#state = withRng(result.state);
      await this.#persist();
      if (before.clock.day !== this.#state.clock.day || this.#state.clock.phase === 'night')
        await this.#saveSecrets();
      const base = this.deps.lineIntervalMs ?? LINE_INTERVAL_MS;
      for (const [i, u] of result.utterances.entries()) {
        const prev = result.utterances[i - 1];
        // 続けて答えるときも、前の発言を読み終えるだけの間をあける
        if (prev && !opts.quiet)
          await (this.deps.wait ?? sleep)(pauseAfter({ text: prev.text, toYou: false }, base));
        this.#utterances.push(u);
        await this.#saveUtterance(u);
        this.#publish();
      }
      if (this.#state.clock.phase === 'ended') await this.#finish();
    } finally {
      this.#busy = false;
    }
    if (!opts.quiet) {
      this.#publish();
      if (awaiting(this.#state).kind === 'auto') await this.advance();
      else await this.#prefetch();
    }
  }

  async #prefetch() {
    if (awaiting(this.#state).kind === 'talk') await this.deps.cpu.prefetch(strip(this.#state));
  }

  async #persist() {
    // 再開のために進行の状態まるごとを暗号化して置く（終わったら公開される）。
    // 状態を先に置き、事実はその後に足す。途中で閉じても、再開のときに状態に合わせて直せる（#reconcileFacts）。
    await this.deps.vault.seal(this.game.id, 'soloState', strip(this.#state));
    const fresh = this.#state.log.slice(this.#saved);
    if (fresh.length) await recordFacts(this.deps.db, this.game.id, fresh);
    this.#saved = this.#state.log.length;
  }

  /**
   * 再開のとき、保存した事実を保存した状態に合わせる。1手の途中で閉じると、事実と状態の片方だけが
   * 保存されていることがある。状態にない事実は消し、状態にあって保存されていない事実は足す。
   */
  async #reconcileFacts(log: SoloStateData['log']) {
    const { db } = this.deps;
    const stored = await db.facts.where('gameId').equals(this.game.id).toArray();
    const want = new Set(log.map((e) => e.id));
    const extra = stored.filter((f) => !want.has(f.id)).map((f) => f.seq!);
    if (extra.length) await db.facts.bulkDelete(extra);
    const have = new Set(stored.map((f) => f.id));
    const missing = log.filter((e) => !have.has(e.id));
    if (missing.length) await recordFacts(db, this.game.id, missing);
    this.#saved = log.length;
  }

  async #saveSecrets() {
    const { vault } = this.deps;
    const s = this.#state.secrets;
    await vault.seal(this.game.id, 'roles', s.roles);
    await vault.seal(this.game.id, 'knowledge', s.knowledge);
    await vault.seal(this.game.id, 'nightActions', s.nightActions);
    await vault.seal(this.game.id, 'seed', this.#state.seed);
  }

  async #saveUtterance(u: CpuUtteranceOut) {
    await this.deps.db.utterances.put({
      id: `${this.game.id}:${this.#utterances.length}`,
      gameId: this.game.id,
      day: u.day,
      at: this.deps.now(),
      speaker: u.speaker,
      ...(u.to !== undefined ? { to: u.to } : {}),
      speakerStatus: 'known',
      text: u.text,
      lineId: u.lineId,
    });
  }

  async #finish() {
    const winner = this.#state.winner!;
    await this.#saveSecrets();
    await finishGame(this.deps.db, this.game.id, { endedAt: this.deps.now(), winner });
    const role = this.#state.secrets.roles[this.#state.you]!;
    const yourTeam = role === 'werewolf' || role === 'madman' ? 'wolf' : 'village';
    await recordSoloGame(this.deps.db, { role, difficulty: this.game.difficulty, won: winner === yourTeam });
    // 終わったので公開する（保存したものを開いて確かめる）
    const opened = await this.deps.vault.reveal(this.game.id);
    this.#revealed = opened.roles as Readonly<Record<PlayerId, Role>>;
    // 本当の役職を players に移す（schema の約束）
    await this.deps.db.transaction('rw', this.deps.db.players, async () => {
      for (const [id, role] of Object.entries(this.#revealed!))
        await this.deps.db.players.where('[gameId+id]').equals([this.game.id, id]).modify({ role });
    });
  }

  #publicView(): SoloView {
    const s = this.#state;
    const board = buildBoard(s.players, s.log);
    const alive = new Set(alivePlayers(board));
    const knowledge = s.secrets.knowledge[s.you]!;
    return {
      gameId: this.game.id,
      day: s.clock.day,
      phase: s.clock.phase,
      round: s.round,
      rounds: s.rounds,
      players: s.players.map((id) => ({
        id,
        name: this.#names[id]!,
        alive: alive.has(id),
        you: id === s.you,
      })),
      you: s.you,
      yourRole: s.secrets.roles[s.you]!,
      yourKnowledge: knowledge,
      log: s.log,
      utterances: [...this.#utterances],
      awaiting: awaiting(s),
      busy: this.#busy,
      ...(s.winner ? { winner: s.winner } : {}),
      ...(this.#revealed ? { revealedRoles: this.#revealed } : {}),
    };
  }

  #publish() {
    this.#view.value = this.#publicView();
  }
}
