import { expect, test, type Locator } from '@playwright/test';
import { storedSetting } from './db';
import { expectNoA11yViolations, withRealSettings } from './fixtures';

const NAMES = ['たく', 'あや', 'けん', 'みお', 'りく', 'ゆい', 'そう', 'はる', 'なな'];
const filterOf = (l: Locator) => l.evaluate((e) => getComputedStyle(e).filter);

test('最低輝度モード: プレイ画面の通知のほかを更に暗くし、次に開いても続く（UX-04）', async ({ page }) => {
  await page.goto('/#/real/new');
  await page.getByRole('radio', { name: /^記録係/ }).check();
  const inputs = page.getByRole('textbox', { name: /^席\d+.*の名前$/ });
  for (let i = 0; i < NAMES.length; i++) await inputs.nth(i).fill(NAMES[i]!);
  await page.getByRole('button', { name: 'この村で始める' }).click();
  const status = page.getByRole('region', { name: 'いまの状況' });
  // 暗くするのは、状況と画面の切り替えの入った上の帯ごと
  const headFilter = () => filterOf(status.locator('..'));
  await expect(status).toContainText('1日目・議論');
  const notices = page.getByRole('region', { name: '通知' });
  const controls = page.getByRole('region', { name: '操作' });
  expect(await headFilter()).toBe('none');

  const dim = (l: Locator) => l.getByRole('checkbox', { name: '最低輝度（通知のほかを暗くする）' });
  await withRealSettings(page, async (sheet) => {
    await dim(sheet).check();
    await expectNoA11yViolations(page);
  });
  await expect.poll(headFilter).toBe('brightness(0.45)');
  expect(await filterOf(controls)).toBe('brightness(0.45)');
  expect(await filterOf(notices)).toBe('none');
  await expectNoA11yViolations(page);

  await expect.poll(() => storedSetting(page, 'dimMode')).toBe(true);
  await page.reload();
  await expect.poll(headFilter).toBe('brightness(0.45)');
  await withRealSettings(page, async (sheet) => {
    await expect(dim(sheet)).toBeChecked();
    await dim(sheet).uncheck();
  });
  await expect.poll(headFilter).toBe('none');
});
