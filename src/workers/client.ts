import * as Comlink from 'comlink';

/**
 * Worker との通信の薄い包み（WRK-01）。Comlink はここにだけ閉じ込め、
 * 必要になれば自前の postMessage に置き換えられるようにする（PLAN §3.2）。
 */
export type WorkerApi<T> = Comlink.Remote<T>;

export interface WorkerClient<T> {
  /** Worker の関数を非同期の関数として呼ぶ。 */
  readonly api: WorkerApi<T>;
  /** Worker を終了する。以後の呼び出しは返らない。 */
  terminate(): void;
  readonly terminated: boolean;
}

/** Worker を起動し、型付きの包みを返す。createWorker は `new Worker(new URL(...), { type: 'module' })` を返す関数。 */
export function createWorkerClient<T>(createWorker: () => Worker): WorkerClient<T> {
  const worker = createWorker();
  const api = Comlink.wrap<T>(worker);
  let terminated = false;
  return {
    api,
    terminate() {
      if (terminated) return;
      terminated = true;
      api[Comlink.releaseProxy]();
      worker.terminate();
    },
    get terminated() {
      return terminated;
    },
  };
}

/**
 * Worker の側で、関数の集まりを公開する。1つの Worker で1回だけ。Safari は入口を2回動かすことがあり、
 * 準備していない2つ目が先に答えてしまう（UX-35。ADR 0045）。
 */
export function exposeWorkerApi<T extends object>(api: T): void {
  const scope = globalThis as { villageLogExposed?: boolean };
  if (scope.villageLogExposed) return;
  scope.villageLogExposed = true;
  Comlink.expose(api);
}

/** 型付き配列などを、複製せずに Worker へ渡す（渡した側では使えなくなる）。 */
export function transfer<T>(value: T, transferables: Transferable[]): T {
  return Comlink.transfer(value, transferables);
}

/** 関数を Worker へ渡す（進み具合の知らせなど。Worker が呼ぶと、渡した側で動く）。 */
export function callback<A extends unknown[]>(fn: (...args: A) => void) {
  return Comlink.proxy(fn);
}

/** 古い世代の結果。 */
export class StaleResultError extends Error {
  constructor() {
    super('新しい依頼が来たので、古い結果を捨てた');
    this.name = 'StaleResultError';
  }
}

/**
 * 最後の依頼の結果だけを返す包み（取り消し）。呼ぶたびに世代番号を上げ、
 * 返ってきた結果が最新の世代でなければ StaleResultError で捨てる（推理の連続した依頼や CPU の先読みの破棄）。
 */
export function latestOnly<A extends unknown[], R>(fn: (...args: A) => Promise<R>) {
  let generation = 0;
  const wrapped = async (...args: A): Promise<R> => {
    const mine = ++generation;
    const result = await fn(...args);
    if (mine !== generation) throw new StaleResultError();
    return result;
  };
  return Object.assign(wrapped, {
    /** 進行中の依頼をすべて古いものにする。 */
    invalidate() {
      generation++;
    },
    get generation() {
      return generation;
    },
  });
}

export function isStale(e: unknown): e is StaleResultError {
  return e instanceof StaleResultError;
}
