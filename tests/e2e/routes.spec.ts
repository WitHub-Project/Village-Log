import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './fixtures';

const ROUTES: [string, string][] = [
  ['#/', 'Village Log'],
  ['#/solo/new', 'ソロの設定'],
  ['#/solo/g1', 'ソロの対戦'],
  ['#/real/new', 'リアルの村の設定'],
  ['#/real/g2', 'リアルの村'],
  ['#/game/g1/board', '盤面'],
  ['#/game/g1/log', 'ログ'],
  ['#/game/g1/review', '振り返り'],
  ['#/archive', '過去ログ'],
  ['#/guide', '遊び方'],
  ['#/guide/solo', '遊び方'],
  ['#/roles', '役職ガイド'],
  ['#/settings', '設定'],
  ['#/about', 'このサイトについて'],
  ['#/terms', 'ご利用について'],
  ['#/privacy', 'プライバシーポリシー'],
  ['#/external', '外部送信について'],
  ['#/contact', 'お問い合わせ'],
];

test('12の画面とサイトの情報の5つのページ、見つからないページ（UI-02・UX-22）', async ({ page }) => {
  for (const [hash, title] of ROUTES) {
    await page.goto(`/${hash}`);
    await expect(page.getByRole('heading', { level: 1 }), hash).toHaveText(title);
  }
  await page.goto('/#/nowhere');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ページが見つかりません');
  await expectNoA11yViolations(page);
  await page.getByRole('button', { name: 'ホームへ戻る' }).click();
  await expect(page).toHaveURL('/');
});

test('進行中のゲームは、戻る操作のあとも「続きから」で戻れる', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
  // 進行中のソロのゲームを保存しておく（アプリが作ったデータベースに直接入れる）
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('village-log');
        open.onsuccess = () => {
          const tx = open.result.transaction('games', 'readwrite');
          tx.objectStore('games').put({
            id: 'g-continue',
            pillar: 'solo',
            mode: 'battle',
            regulation: { id: 'r', name: '9人', roles: {} },
            startedAt: 1,
            status: 'playing',
          });
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(new Error(String(tx.error)));
        };
        open.onerror = () => reject(new Error(String(open.error)));
      }),
  );
  await page.reload();
  const cont = page.getByRole('link', { name: 'ソロの対局を続ける' });
  await expect(cont).toBeVisible();
  await cont.click();
  await expect(page).toHaveURL(/#\/solo\/g-continue$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ソロの対戦');
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
  await expect(page.getByRole('link', { name: 'ソロの対局を続ける' })).toBeVisible();
  await expectNoA11yViolations(page);
});
