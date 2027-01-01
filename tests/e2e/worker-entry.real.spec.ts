import { expect, test } from '@playwright/test';

/**
 * Worker の入口が2回動いても、音声入力が使える（UX-35）。`pnpm e2e:real` だけが走らせる。
 * Safari で起きることを、認識の部品に入口を読み込ませて起こす。
 */
test.use({ serviceWorkers: 'block' });
test('音声認識の Worker の入口が2回動いても、話した声が文字になる', async ({ page, context }) => {
  test.setTimeout(120_000);
  let entry = '';
  const again: string[] = [];
  context.on('request', (r) => {
    if (r.url().endsWith('?again')) again.push(r.url());
    else if (/\/speech\.worker-[^/]+\.js$/.test(r.url())) entry = r.url();
  });
  await context.route(/\/speech-engine-[^/]+\.js$/, async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: `import "${entry}?again";${await res.text()}` });
  });

  await page.goto('/#/real/new');
  await page.getByRole('radio', { name: /^記録係/ }).check();
  const inputs = page.getByRole('textbox', { name: /^席\d+.*の名前$/ });
  for (let i = 0; i < 9; i++) await inputs.nth(i).fill(`人${i + 1}`);
  await page.getByRole('button', { name: 'この村で始める' }).click();
  await page.getByRole('button', { name: 'モデルを保存して音声入力を始める' }).click();
  const talk = page.getByRole('button', { name: /^(押して話す|録音中)/ });
  await expect(talk).toBeEnabled({ timeout: 90_000 });
  // 入口がもう一度読まれた（空振りしていない）
  expect(entry).not.toBe('');
  expect(again).toEqual([`${entry}?again`]);

  await talk.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  const b = (await talk.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(4500);
  await page.mouse.up();
  await expect(page.getByRole('list', { name: '発言のログ' })).toContainText('占い師です', {
    timeout: 20_000,
  });
});
