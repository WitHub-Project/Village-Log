import { expect, test } from '@playwright/test';
import { putRecords } from './db';
import { expectNoA11yViolations } from './fixtures';

const NAMES = ['たく', 'あや', 'けん', 'みお', 'りく', 'ゆい', 'そう', 'はる', 'なな'];
const seg = (text: string) => ({ text, confidence: 0.95, startMs: 0, endMs: 900 });

test('記録係モード: 役職を入れず、全員を偏りなく推理し、アドバイスは出さない（REAL-07）', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
  await putRecords(page, 'settings', [
    { key: 'e2eSpeechScript', value: [{ segments: [seg('占い師COします')], final: seg('占い師COします') }] },
  ]);
  await page.goto('/#/real/new');
  await page.getByRole('radio', { name: /^記録係/ }).check();
  await expect(page.getByRole('region', { name: 'あなたの役職' })).toHaveCount(0);
  const inputs = page.getByRole('textbox', { name: /^席\d+.*の名前$/ });
  for (let i = 0; i < NAMES.length; i++) await inputs.nth(i).fill(NAMES[i]!);
  await page.getByRole('button', { name: 'この村で始める' }).click();
  await expect(page).toHaveURL(/#\/real\/[0-9a-f-]{36}$/);
  const id = /#\/real\/(.+)$/.exec(page.url())![1]!;

  await expect(page.getByRole('region', { name: 'いまの状況' })).toContainText('記録係');
  await expect(page.getByRole('button', { name: /★/ })).toHaveCount(0);

  // 話す: 中央から あや の方へ
  const c = (await page.getByRole('button', { name: /押して話す/ }).boundingBox())!;
  const t = (await page.getByRole('button', { name: /^あや/ }).boundingBox())!;
  await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
  await page.mouse.down();
  await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByRole('list', { name: '発言のログ' })).toContainText('占い師COします');

  // 議論の間でも、アドバイスは出さない（通知は矛盾だけ）
  const notices = page.getByRole('region', { name: '通知' });
  await page.waitForTimeout(300);
  await expect(notices.getByText(/^(聞く|整理する|主張する)$/)).toHaveCount(0);
  await expectNoA11yViolations(page);

  // 結果を手入力（結果が出ると推理を出す）
  await page.getByRole('group', { name: '手入力' }).getByRole('button', { name: '占い結果' }).click();
  const sheet = page.getByRole('dialog', { name: '占い結果を記録する' });
  await sheet.getByRole('combobox', { name: '結果を出した人' }).selectOption({ label: 'あや' });
  await sheet.getByRole('combobox', { name: '対象' }).selectOption({ label: 'そう' });
  await sheet.getByRole('button', { name: '記録する' }).click();
  await expect(page.getByRole('list', { name: '発言のログ' })).toContainText('あや: 占い: そう 白');

  // 盤面: あなたはいない。9人全員の人狼度を記録からの推定で出す
  await page.goto(`/#/game/${id}/board`);
  const people = page.getByRole('list', { name: 'プレイヤー' }).getByRole('listitem');
  await expect(people).toHaveCount(9);
  await expect(page.getByText('（あなた）')).toHaveCount(0);
  await expect(page.getByRole('meter', { name: /の人狼度$/ })).toHaveCount(9);
  await expect(people.first()).toContainText(/^たく生存推定 \d+%/);
});
