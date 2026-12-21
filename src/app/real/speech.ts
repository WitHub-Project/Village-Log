import { signal, type ReadonlySignal } from '@preact/signals';
import type { SpeechInitResult } from '@domain/ports/ai-core';
import type { ScriptedUtterance } from '@domain/ports/fakes';
import type { PlayerId } from '@domain/types';
import { createWorkerClient } from '@workers/client';
import type { SpeechApi, StopResult } from '@workers/speech.worker';

/**
 * 音声入力（REAL-02）。音声入力の画面を開いたときだけ speech Worker を起動し、閉じたら終了する。
 * モデルの読み込み中も手入力で使える（state が ready になるまでは録音のボタンを出さない）。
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

/** 認識の補正に使う語（プレイヤー名・読み・役職名。重なりを除く）。 */
export function speechHints(
  players: readonly { readonly name: string; readonly reading?: string }[],
): string[] {
  return [
    ...new Set([...players.flatMap((p) => [p.name, ...(p.reading ? [p.reading] : [])]), ...ROLE_HINTS]),
  ];
}

/** メモリの少ない端末（deviceMemory が 4GB 以下。分からなければ少ないとみなす）。 */
export const isLowMemory = (deviceMemory: number | undefined): boolean =>
  deviceMemory === undefined || deviceMemory <= 4;

export type SpeechState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly info: SpeechInitResult }
  | { readonly kind: 'failed'; readonly error: string }
  | { readonly kind: 'closed' };

export interface SpeechInput {
  readonly state: ReadonlySignal<SpeechState>;
  start(): Promise<void>;
  stop(): Promise<StopResult>;
  /** 画面を閉じたとき（Worker を終了する）。 */
  close(): void;
}

export interface OpenSpeechOptions {
  readonly players: readonly { readonly id: PlayerId; readonly name: string; readonly reading?: string }[];
  readonly deviceMemory?: number;
  readonly script?: readonly ScriptedUtterance[];
  readonly createWorker?: () => Worker;
}

export function openSpeech(opts: OpenSpeechOptions): SpeechInput {
  const state = signal<SpeechState>({ kind: 'loading' });
  const client = createWorkerClient<SpeechApi>(
    opts.createWorker ??
      (() => new Worker(new URL('../../workers/speech.worker.ts', import.meta.url), { type: 'module' })),
  );
  const ready = client.api
    .init({
      hints: speechHints(opts.players),
      lowMemory: isLowMemory(opts.deviceMemory),
      ...(opts.script ? { script: opts.script } : {}),
    })
    .then(
      (info) => {
        if (state.value.kind === 'loading') state.value = { kind: 'ready', info };
      },
      (e: unknown) => {
        state.value = { kind: 'failed', error: e instanceof Error ? e.message : String(e) };
      },
    );
  return {
    state,
    async start() {
      await ready;
      if (state.value.kind !== 'ready') throw new Error('音声入力を使えない');
      await client.api.start();
    },
    async stop() {
      return client.api.stop();
    },
    close() {
      if (state.value.kind === 'closed') return;
      state.value = { kind: 'closed' };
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
    start: () => Promise.reject(new Error('軽量モードでは音声入力を使わない')),
    stop: () => Promise.resolve({ final: null, segments: [], bufferCleared: true }),
    close: () => undefined,
  };
}
