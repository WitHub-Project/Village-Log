import type { Plugin } from 'vite';

interface ChunkImports {
  readonly fileName: string;
  readonly isEntry: boolean;
  readonly imports: readonly string[];
  readonly dynamicImports: readonly string[];
}

/** Worker の入口を読み込んでいる部品（「部品 → 入口」）。 */
export function entryImporters(chunks: readonly ChunkImports[]): string[] {
  const entries = new Set(chunks.filter((c) => c.isEntry).map((c) => c.fileName));
  return chunks.flatMap((c) =>
    [...c.imports, ...c.dynamicImports].filter((f) => entries.has(f)).map((f) => `${c.fileName} → ${f}`),
  );
}

/**
 * Worker の入口を、ほかの部品が読み込まないことを確かめる（UX-35。ADR 0045）。
 * Safari は、遅れて読んだ部品が入口を読み込むと、入口をもう一度動かす（WebKit 324459）。準備していない2つ目が
 * 先に答えるので、音声入力が使えなくなった。共通の部品は workerChunks で別のファイルに分ける。
 */
export function workerEntryCheck(): Plugin {
  return {
    name: 'village-log-worker-entry-check',
    generateBundle(_, bundle) {
      const bad = entryImporters(Object.values(bundle).filter((c) => c.type === 'chunk'));
      if (bad.length > 0)
        this.error(`Worker の入口を読み込む部品がある（Safari で入口が2回動く）: ${bad.join('、')}`);
    },
  };
}

/**
 * 入口と、遅れて読む部品の両方が使うもの（モデルの一覧）を、入口から分ける。
 * 足りなければ workerEntryCheck がビルドを止めるので、ここに足す。
 */
export const workerChunks = {
  codeSplitting: {
    groups: [
      {
        name: 'worker-shared',
        test: /witcore[\\/]dist[\\/](chibi[\\/]models|speech[\\/]models|shared)|src[\\/]workers[\\/]speech-models/,
      },
    ],
  },
};
