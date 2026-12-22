import { expect, test, type Page } from '@playwright/test';
import { putRecords } from '../db';
import { expectNoA11yViolations } from '../fixtures';

/**
 * 主な流れ（UI-11）: ホーム → ソロの設定 → 対戦（発言・みんなの話を聞く）→ 投票 → 夜 → 決着 → 振り返り。
 * 途中で再読み込みして、ホームの「続きから」で戻る。固定シードと短い表示間隔（画面テストのビルドだけの設定）。
 */
const status = (page: Page) => page.getByRole('region', { name: 'いまの状況' });

async function playUntil(page: Page, done: () => Promise<boolean>) {
  for (let i = 0; i < 200; i++) {
    if (await done()) return;
    const ended = page.getByRole('region', { name: 'ゲーム終了' });
    if (await ended.isVisible()) return;
    const vote = page.getByRole('region', { name: '投票する人を選ぶ' });
    const night = page.getByRole('region', { name: /(占う|守る|襲撃する)人を選ぶ/ });
    const next = page.getByRole('button', { name: 'みんなの話を聞く' });
    // 進行中（ボタンが止まっている）あいだに画面が変わることがあるので、押せるものだけを短い待ちで押す
    const morning = page.getByRole('button', { name: /日目の議論へ$/ });
    const decide = page.getByRole('button', { name: /さん(に投票する|を占う|を守る|を襲う)$/ });
    const target = (await morning.isVisible())
      ? morning
      : (await decide.isVisible())
        ? decide
        : (await vote.isVisible())
          ? vote.getByRole('button').first()
          : (await night.isVisible())
            ? night.getByRole('button').first()
            : next;
    if ((await target.isVisible()) && (await target.isEnabled({ timeout: 500 }).catch(() => false)))
      await target.click({ timeout: 2_000 }).catch(() => undefined);
    await page.waitForTimeout(50);
  }
  throw new Error('終わらない');
}

test('ソロ1戦: 設定 → 対戦 → 投票 → 夜 → 決着 → 振り返り。途中で再読み込みして「続きから」', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
  await expectNoA11yViolations(page);
  await putRecords(page, 'settings', [
    { key: 'e2eSoloOverrides', value: { seed: 11, lineIntervalMs: 0, autoTalk: false } },
  ]);

  // 設定
  await page.getByRole('link', { name: /一人で遊ぶ/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ソロの設定');
  await page.getByRole('radio', { name: '9人村' }).check();
  await page.getByRole('combobox', { name: 'あなたの役職' }).selectOption('seer');
  await page.getByText('くわしい設定').click();
  await page.getByRole('combobox', { name: '1日の議論（ラウンド）' }).selectOption('3');
  await expectNoA11yViolations(page);
  await page.getByRole('button', { name: '9人村で始める' }).click();

  // 対戦: CO と結果報告（議論は「みんなの話を聞く」で進み始める）
  await expect(status(page)).toContainText('1日目・議論');
  await expect(status(page)).toContainText('あなたは占い師');
  await page.getByRole('button', { name: 'CO', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '占い師' }).click();
  await expect(page.getByRole('list', { name: '議論のログ' })).toContainText('占い師COします');
  await page.getByRole('button', { name: /^結果報告（/ }).click();
  await expect(page.getByRole('list', { name: '議論のログ' })).toContainText('占いの結果');
  await expectNoA11yViolations(page);

  // 1日目の投票と夜を終えて2日目まで
  await playUntil(page, async () => (await status(page).textContent())?.includes('2日目') ?? false);

  // 再読み込みしてホームへ。「続きから」で戻る
  const url = page.url();
  await page.reload();
  await page.goto('/#/');
  const cont = page.getByRole('link', { name: 'ソロの対局を続ける' });
  await expect(cont).toBeVisible();
  await cont.click();
  await expect(page).toHaveURL(url);
  await expect(status(page)).toContainText('2日目');
  await expect(page.getByRole('list', { name: '議論のログ' })).toContainText('占い師COします');

  // 決着まで
  await playUntil(page, () => Promise.resolve(false));
  const ended = page.getByRole('region', { name: 'ゲーム終了' });
  await expect(ended).toContainText(/(村人|人狼)陣営の勝ちです。/);
  await expectNoA11yViolations(page);

  // 振り返り
  await ended.getByRole('link', { name: '振り返りを見る' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('振り返り');
  await expect(page.getByRole('region', { name: '全員の役職' }).getByRole('row')).toHaveCount(10);
  await expect(page.getByRole('region', { name: '戦績' })).toContainText('全体: 1戦');
  await expectNoA11yViolations(page);

  // ホームの過去の対局に出る
  await page.goto('/#/');
  await expect(page.getByRole('region', { name: '過去の対局' }).getByRole('listitem')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'ソロの対局を続ける' })).toHaveCount(0);
});
