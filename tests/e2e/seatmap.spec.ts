import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './fixtures';

const center = async (l: Locator) => {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
const events = (page: Page) => page.getByRole('list', { name: '操作の記録' }).getByRole('listitem');
const seat = (page: Page, id: string) => page.locator(`[data-seat="${id}"]`);
const lastEvents = async (page: Page, n: number) => (await events(page).allTextContents()).slice(-n);

test('座席マップ: 方向スワイプ・話者未定と後からのタップ・長押し・カードの付け替え、席が選ばれるまで0.05秒以内（REAL-04）', async ({
  page,
}) => {
  await page.goto('/diagnostics/seatmap.html');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('座席マップ');
  const centerBtn = page.getByRole('button', { name: /押して話す/ });

  // 大きさ: 中央88px以上、席48px以上。死亡は選べない。次の話者候補は大きく
  const cb = (await centerBtn.boundingBox())!;
  expect(Math.min(cb.width, cb.height)).toBeGreaterThanOrEqual(88);
  for (const id of ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9']) {
    const b = (await seat(page, id).boundingBox())!;
    expect(Math.min(b.width, b.height), id).toBeGreaterThanOrEqual(48);
  }
  await expect(seat(page, 'p7')).toBeDisabled();
  await expect(seat(page, 'p4')).toHaveAccessibleName(/次の話者候補/);
  await expect(seat(page, 'p1')).toHaveAccessibleName('あなた（★）');
  await expectNoA11yViolations(page);

  // 1. 方向スワイプ: 中央から向かいのケイ（p5）へ。選ばれるまでの時間を測る
  await page.evaluate(() => {
    const w = window as unknown as { moves: number[]; picks: number[] };
    w.moves = [];
    w.picks = [];
    document.addEventListener('pointermove', (e) => w.moves.push(e.timeStamp), true);
    new MutationObserver(() => w.picks.push(performance.now())).observe(
      document.querySelector('[data-seat="p5"]')!,
      {
        attributes: true,
        attributeFilter: ['data-selected'],
      },
    );
  });
  const c = await center(centerBtn);
  const target = await center(seat(page, 'p5'));
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x + (target.x - c.x) * 0.5, c.y + (target.y - c.y) * 0.5, { steps: 6 });
  await expect(seat(page, 'p5')).toHaveAttribute('data-selected', 'true');
  await expect(page.getByRole('button', { name: /録音中/ })).toBeVisible();
  const latency = await page.evaluate(() => {
    const w = window as unknown as { moves: number[]; picks: number[] };
    const pick = w.picks[0]!;
    const move = Math.max(...w.moves.filter((m) => m <= pick));
    return pick - move;
  });
  expect(latency).toBeLessThan(50);
  await page.mouse.up();
  await expect(events(page)).toHaveText(['start:-', 'speaker:p5', 'end:p5']);

  // 2. 動かさずに押して離すと話者未定。あとで席をタップして決める
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.waitForTimeout(150);
  await page.mouse.up();
  expect(await lastEvents(page, 2)).toEqual(['start:-', 'end:-']);
  await seat(page, 'p3').click();
  expect(await lastEvents(page, 1)).toEqual(['assign:p3']);

  // 3. 席の長押しでその人の録音
  const p6 = await center(seat(page, 'p6'));
  await page.mouse.move(p6.x, p6.y);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  expect(await lastEvents(page, 2)).toEqual(['start:p6', 'end:p6']);

  // 4. 直前の発言カードを席へドラッグして付け替える（死亡した人には付け替えない）
  const card = page.getByRole('note', { name: /直前の発言/ });
  await expect(card).toContainText('タク');
  const from = await center(card);
  const to = await center(seat(page, 'p4'));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  expect(await lastEvents(page, 1)).toEqual(['reassign:p4']);
  await expect(card).toContainText('ミオ');
});

test('長机とコの字でも席を並べ、自分は手前に置く', async ({ page }) => {
  for (const shape of ['long', 'ushape']) {
    await page.goto(`/diagnostics/seatmap.html?shape=${shape}`);
    const you = (await seat(page, 'p1').boundingBox())!;
    for (const id of ['p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9']) {
      const b = (await seat(page, id).boundingBox())!;
      expect(b.y, `${shape} ${id}`).toBeLessThanOrEqual(you.y + 1);
    }
  }
});
