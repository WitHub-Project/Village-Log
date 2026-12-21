import { expect, test, type Locator } from '@playwright/test';
import { storedSetting } from './db';
import { expectNoA11yViolations } from './fixtures';

const NAMES = ['たく', 'あや', 'けん', 'みお', 'りく', 'ゆい', 'そう', 'はる', 'なな'];
const filterOf = (l: Locator) => l.evaluate((e) => getComputedStyle(e).filter);

test('最低輝度モード: プレイ画面の通知のほかを更に暗くし、次に開いても続く（UX-04）', async ({ page }) => {
  await page.goto('/#/real/new');
  await page.getByRole('radio', { name: /^記録係/ }).check();
  const inputs = page.getByRole('textbox', { name: /^席\d+.*の名前$/ });
  for (let i = 0; i < NAMES.length; i++) await inputs.nth(i).fill(NAMES[i]!);
  await page.getByRole('button', { name: 'この村で始める' }).click();
  const status = page.getByRole('region', { name: 'いまの状況' });
  await expect(status).toContainText('1日目・議論');
  const notices = page.getByRole('region', { name: '通知' });
  const controls = page.getByRole('region', { name: '操作' });
  expect(await filterOf(status)).toBe('none');

  const dim = page.getByRole('checkbox', { name: '最低輝度（通知のほかを暗くする）' });
  await dim.check();
  await expect.poll(() => filterOf(status)).toBe('brightness(0.45)');
  expect(await filterOf(controls)).toBe('brightness(0.45)');
  expect(await filterOf(notices)).toBe('none');
  await expectNoA11yViolations(page);

  await expect.poll(() => storedSetting(page, 'dimMode')).toBe(true);
  await page.reload();
  await expect(dim).toBeChecked();
  await expect.poll(() => filterOf(status)).toBe('brightness(0.45)');
  await dim.uncheck();
  await expect.poll(() => filterOf(status)).toBe('none');
});
