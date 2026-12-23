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

/** 何日か前の時刻。保存期間（はじめは90日）を過ぎた対局は開いたときに消えるので、終わった対局は今から数えて作る。 */
export const daysAgo = (days: number): number => Date.now() - days * 24 * 60 * 60 * 1000;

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

/** 設定に保存された値（保存が終わるのを待つのに使う）。 */
export function storedSetting(page: Page, key: string): Promise<unknown> {
  return page.evaluate(
    (k) =>
      new Promise<unknown>((resolve) => {
        const o = indexedDB.open('village-log');
        o.onsuccess = () => {
          const r = o.result.transaction('settings').objectStore('settings').get(k);
          r.onsuccess = () => {
            resolve((r.result as { value?: unknown } | undefined)?.value);
            o.result.close();
          };
        };
      }),
    key,
  );
}
