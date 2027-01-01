import { signal, type ReadonlySignal } from '@preact/signals';
import type { SpeechInitResult, SpeechSegment } from '@domain/ports/witcore';
import type { ScriptedUtterance } from '@domain/ports/fakes';
import type { PlayerId } from '@domain/types';
import { callback, createWorkerClient, transfer } from '@workers/client';
import { NO_SOUND } from '@workers/port-audio';
import type { SpeechApi, StopResult } from '@workers/speech.worker';
import { appUpdates } from '../shared/pwa';
import { calledName, fixHeardCo, fixHeardNames } from '../shared/names';
import { openAgain, openMic, type Mic } from './mic';

/**
 * 音声入力（REAL-02・REAL-11）。音声入力の画面を開いたときだけ speech Worker を起動し、閉じたら終了する。
 * モデルは大きい（約31MB）ので、開いただけでは取らない。「音声入力を始める」を押したら（prepare）、
 * マイクの許可を求め、モデルを取って読み込む。その間も手入力で使える（ready になるまで録音のボタンは止める）。
 */
export const ROLE_HINTS = [
  '占い師',
  '霊能者',
  '騎士',
  '人狼',
  '狂人',
  '村人',
  'CO',
  '白',
  '黒',
  'グレー',
  '吊り',
  '護衛',
];

/**
 * 音声認識に登録する語（プレイヤー名・読み・役職名。重なりを除く）。
 * 名前は「さん」を付けた形も入れる。短い名前（「ソウ」「サヤ」など）は、その方が正しく書かれる（ADR 0042）。
 */
export function speechHints(
  players: readonly { readonly name: string; readonly reading?: string }[],
): string[] {
  return [
    ...new Set([
      ...players
        .flatMap((p) => [calledName(p.name), ...(p.reading ? [p.reading] : [])])
        .flatMap((name) => [name, `${name}さん`]),
      ...ROLE_HINTS,
    ]),
  ];
}

/** 準備が済んでから、使われないマイクを閉じるまで。 */
const IDLE_MIC_MS = 1000;

/** メモリの少ない端末（deviceMemory が 4GB 以下。分からなければ少ないとみなす）。 */
export const isLowMemory = (deviceMemory: number | undefined): boolean =>
  deviceMemory === undefined || deviceMemory <= 4;

export type SpeechState =
  /** 使えるかを調べている。 */
  | { readonly kind: 'loading' }
  /** 「音声入力を始める」を待っている。downloadBytes は初めに取る大きさ（端末にあれば0）。 */
  | {
      readonly kind: 'setup';
      readonly downloadBytes: number;
      readonly lowMemory: boolean;
      readonly error?: string;
    }
  | { readonly kind: 'downloading'; readonly loaded: number; readonly total: number }
  /** モデルを読み込んでいる。 */
  | { readonly kind: 'preparing' }
  | { readonly kind: 'ready'; readonly info: SpeechInitResult }
  | { readonly kind: 'failed'; readonly error: string }
  | { readonly kind: 'closed' };

export interface SpeechInput {
  readonly state: ReadonlySignal<SpeechState>;
  /** 「音声入力を始める」（ボタンの操作の中で呼ぶ）。失敗したら setup に戻り、error を出す。 */
  prepare(): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<StopResult>;
  /** 押す前にマイクを開いておく（押してから開くと、話し始めが欠ける）。画面に戻ったときも開き直す。 */
  wake(): void;
  /** 使わない間、マイクを閉じる。 */
  rest(): void;
  /** 画面を閉じたとき（Worker を終了する）。 */
  close(): void;
}

export interface OpenSpeechOptions {
  readonly players: readonly { readonly id: PlayerId; readonly name: string; readonly reading?: string }[];
  readonly deviceMemory?: number;
  readonly script?: readonly ScriptedUtterance[];
  readonly createWorker?: () => Worker;
  /** テストで差し替える。 */
  readonly openMic?: () => Promise<Mic>;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function openSpeech(opts: OpenSpeechOptions): SpeechInput {
  const state = signal<SpeechState>({ kind: 'loading' });
  const isClosed = () => state.value.kind === 'closed';
  const set = (s: SpeechState) => {
    if (!isClosed()) state.value = s;
  };
  const client = createWorkerClient<SpeechApi>(
    opts.createWorker ??
      (() => new Worker(new URL('../../workers/speech.worker.ts', import.meta.url), { type: 'module' })),
  );
  const { script } = opts;
  const lowMemory = isLowMemory(
    opts.deviceMemory ?? (navigator as { readonly deviceMemory?: number }).deviceMemory,
  );
  const init = { hints: speechHints(opts.players), lowMemory };
  const setup = async (error?: string) => {
    const { downloadBytes } = await client.api.status();
    set({ kind: 'setup', downloadBytes, lowMemory, ...(error ? { error } : {}) });
  };
  const names = opts.players.map((p) => p.name);
  const fixText = (s: SpeechSegment): SpeechSegment => ({
    ...s,
    text: fixHeardCo(fixHeardNames(s.text, names)),
  });
  const failed = (e: unknown) => set({ kind: 'failed', error: message(e) });
  const opened: Promise<void> = script
    ? client.api.initScripted(init, script).then((info) => set({ kind: 'ready', info }), failed)
    : setup().catch(failed);

  let mic: Mic | undefined;
  let press = 0;
  let rests = 0;
  let opening: Promise<Mic> | undefined;
  let awake = false;
  const useMic = (): Promise<Mic> => {
    if (mic?.alive) return Promise.resolve(mic);
    opening ??= connectMic().finally(() => (opening = undefined));
    return opening;
  };
  const connectMic = async (): Promise<Mic> => {
    mic?.close();
    mic = undefined;
    const before = rests;
    const m = await openAgain(opts.openMic ?? openMic);
    // 開いている間に閉じるように言われた（画面を離れた）
    if (isClosed() || rests !== before) {
      m.close();
      throw new Error('音声入力を使えない');
    }
    await client.api.attachAudio(transfer(m.port, [m.port]));
    mic = m;
    return m;
  };
  /** 開けなくてもここでは知らせない（押したときに start が失敗として伝える）。 */
  const warm = () => {
    if (awake && !script && state.value.kind === 'ready' && document.visibilityState === 'visible')
      void useMic().catch(() => undefined);
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', warm);
  const rest = () => {
    awake = false;
    rests++;
    mic?.close();
    mic = undefined;
  };

  return {
    state,
    async prepare() {
      await opened;
      if (state.value.kind !== 'setup') return;
      const { downloadBytes } = state.value;
      set({ kind: 'preparing' });
      try {
        // 先に許可を求める（断られたら、大きなモデルは取らない）。取っている間はマイクを閉じておく。
        // 取らないときは開いたままにする（iPhone は、閉じてすぐ開き直すと失敗することがある。UX-34）
        await useMic();
        if (downloadBytes > 0) rest();
        const info = await client.api.prepare(
          init,
          callback((loaded: number, total: number) =>
            set(loaded < total ? { kind: 'downloading', loaded, total } : { kind: 'preparing' }),
          ),
        );
        set({ kind: 'ready', info });
        // 読み込んでいる間に、声で話す欄を閉じていた
        setTimeout(() => {
          if (!awake) rest();
        }, IDLE_MIC_MS);
      } catch (e) {
        rest();
        // 前の版のアプリだと、もう配っていないモデルを取りに行く。新しい版を取っておく
        void appUpdates.check().catch(() => undefined);
        await setup(message(e)).catch(failed);
      }
    },
    async start() {
      await opened;
      if (state.value.kind !== 'ready') throw new Error('音声入力を使えない');
      if (script) return client.api.start();
      const m = await useMic();
      const n = ++press;
      m.begin(n);
      try {
        await client.api.start(n);
      } catch (e) {
        m.end(n);
        throw e;
      }
    },
    async stop() {
      mic?.end(press);
      let r: StopResult;
      try {
        r = await client.api.stop();
      } catch (e) {
        // 音が届いていないマイクは、開き直さないと直らない
        if (message(e) === NO_SOUND) {
          mic?.close();
          mic = undefined;
          warm();
        }
        throw e;
      }
      return { ...r, final: r.final && fixText(r.final), segments: r.segments.map(fixText) };
    },
    wake() {
      awake = true;
      warm();
    },
    rest,
    close() {
      if (isClosed()) return;
      state.value = { kind: 'closed' };
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', warm);
      rest();
      void client.api.dispose().catch(() => undefined);
      client.terminate();
    },
  };
}

/** 音声入力を読み込まない（電池の軽量モード。UX-06）。Worker もモデルも作らない。 */
export function noSpeech(): SpeechInput {
  const state = signal<SpeechState>({ kind: 'closed' });
  return {
    state,
    prepare: () => Promise.resolve(),
    start: () => Promise.reject(new Error('軽量モードでは音声入力を使わない')),
    stop: () => Promise.resolve({ final: null, segments: [], bufferCleared: true }),
    wake: () => undefined,
    rest: () => undefined,
    close: () => undefined,
  };
}
