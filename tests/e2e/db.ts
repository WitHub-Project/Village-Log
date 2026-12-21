import type { Page } from '@playwright/test';

/** アプリのデータベース（village-log）の games に直接入れる（画面テストの準備）。 */
export async function putGames(page: Page, games: readonly Record<string, unknown>[]): Promise<void> {
  await page.evaluate(
    (rows) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('village-log');
        open.onsuccess = () => {
          const tx = open.result.transaction('games', 'readwrite');
          for (const r of rows) tx.objectStore('games').put(r);
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(new Error(String(tx.error)));
        };
        open.onerror = () => reject(new Error(String(open.error)));
      }),
    games,
  );
}

export const game = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  pillar: 'solo',
  mode: 'battle',
  regulation: { id: 'r', name: '9人', roles: {} },
  startedAt: Date.UTC(2026, 11, 20, 3),
  status: 'playing',
  ...extra,
});

/** 任意のストアにまとめて入れる。 */
export async function putRecords(page: Page, store: string, rows: readonly unknown[]): Promise<void> {
  await page.evaluate(
    ({ store, rows }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('village-log');
        open.onsuccess = () => {
          const tx = open.result.transaction(store, 'readwrite');
          for (const r of rows) tx.objectStore(store).put(r);
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(new Error(String(tx.error)));
        };
        open.onerror = () => reject(new Error(String(open.error)));
      }),
    { store, rows },
  );
}
