import { expect, test, type Page } from '@playwright/test';
import { putRecords } from './db';
import { expectNoA11yViolations } from './fixtures';

const NAMES = ['たく', 'あや', 'けん', 'みお', 'りく', 'ゆい', 'そう', 'はる', 'なな'];
const seg = (text: string) => ({ text, confidence: 0.95, startMs: 0, endMs: 900 });
const seat = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name}`) });
const center = async (page: Page, l: ReturnType<Page['getByRole']>) => {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

test('ログの修正と話者の付け替え: 直前の発言カードを席へドラッグ、ログで話者を付け替え・タグを消す（REAL-08）', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
  await putRecords(page, 'settings', [
    { key: 'e2eSpeechScript', value: [{ segments: [seg('占い師COします')], final: seg('占い師COします') }] },
  ]);
  await page.goto('/#/real/new');
  await page.getByRole('radio', { name: /^記録係/ }).check();
  const inputs = page.getByRole('textbox', { name: /^席\d+.*の名前$/ });
  for (let i = 0; i < NAMES.length; i++) await inputs.nth(i).fill(NAMES[i]!);
  await page.getByRole('button', { name: 'この村で始める' }).click();
  await expect(page).toHaveURL(/#\/real\/[0-9a-f-]{36}$/);
  const id = /#\/real\/(.+)$/.exec(page.url())![1]!;

  // あや の方へ話す
  const c = await center(page, page.getByRole('button', { name: /押して話す/ }));
  const t = await center(page, seat(page, 'あや'));
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(t.x, t.y, { steps: 6 });
  await page.mouse.up();
  const card = page.getByRole('note', { name: /直前の発言/ });
  await expect(card).toContainText('あや');
  await expect(card).toContainText('占い師COします');

  // 直前の発言カードを けん の席へドラッグして付け替える
  await card.scrollIntoViewIfNeeded();
  const from = await center(page, card);
  const to = await center(page, seat(page, 'けん'));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await page.mouse.up();
  await expect(card).toContainText('けん');
  const playLog = page.getByRole('list', { name: '発言のログ' });
  await expect(playLog).toContainText('けん占い師COします［占い師CO］');

  // ログ: 付け替えた話者とタグ。元の話者のタグは残らない
  await page.goto(`/#/game/${id}/log`);
  const log = page.getByRole('list', { name: '発言のログ' });
  await expect(log.getByRole('listitem').first()).toContainText('けん：占い師COします');
  await expect(log.getByRole('list', { name: 'タグ' }).getByRole('listitem')).toHaveCount(1);
  await expectNoA11yViolations(page);

  // ログで話者を付け替える
  await page.getByRole('button', { name: 'けんの発言の話者を付け替える' }).click();
  const sheet = page.getByRole('dialog', { name: '「占い師COします」を話した人' });
  await sheet.getByRole('button', { name: 'りく' }).click();
  await expect(log.getByRole('listitem').first()).toContainText('りく：占い師COします');
  await expect(log.getByRole('list', { name: 'タグ' }).getByRole('listitem')).toHaveCount(1);

  // タグを消す
  await page.getByRole('button', { name: '占い師COのタグを消す' }).click();
  await expect(log.getByRole('list', { name: 'タグ' })).toHaveCount(0);

  // プレイ画面に戻ると、保存から作り直して同じ内容
  await page.goto(`/#/real/${id}`);
  await expect(playLog).toContainText('りく占い師COします');
  await expect(playLog).not.toContainText('［占い師CO］');
});
