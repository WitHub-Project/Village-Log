import { expect, test, type Page } from '@playwright/test';
import { PUBLIC_PAGES } from '../../src/app/site/pages';
import { expectNoA11yViolations } from './fixtures';

/**
 * サイトの情報のページとお問い合わせ（UX-22・ADR 0033）。
 * お問い合わせの受付先への通信は、必ずテストの中で受ける（本物の受付先には書かない）。
 */
test.use({ serviceWorkers: 'block' });

const LINKS = [
  'このサイトについて',
  'ご利用について',
  'プライバシーポリシー',
  '外部送信について',
  'お問い合わせ',
];

test('ホームの下から5つのページを開け、先頭から読める', async ({ page }) => {
  for (const name of LINKS) {
    await page.goto('/#/');
    const nav = page.getByRole('navigation', { name: 'このサイトの情報' });
    await expect(nav.getByRole('link')).toHaveText(LINKS);
    await nav.getByRole('link', { name }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
    await expect(page).toHaveTitle(PUBLIC_PAGES.find((p) => p.name === name)!.title);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(nav.getByRole('link', { name })).toHaveAttribute('aria-current', 'page');
    await expectNoA11yViolations(page);
  }
});

test('設定からも開け、プライバシーポリシーから外部送信についてへ移れる', async ({ page }) => {
  await page.goto('/#/settings');
  const card = page.getByRole('region', { name: 'このサイトの情報' });
  await card.getByRole('link', { name: 'プライバシーポリシー' }).click();
  const outside = page.getByRole('region', { name: '3. 外部へ送る情報' });
  await outside.getByRole('link', { name: '外部送信について' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('外部送信について');
  await page.getByRole('link', { name: 'ホームへ', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
});

/** 受付先の代わり。答えを順に返し、送られた中身を残す。 */
async function desk(page: Page, answers: unknown[]): Promise<Record<string, string>[]> {
  const sent: Record<string, string>[] = [];
  await page.route('https://script.google.com/**', async (route) => {
    sent.push(Object.fromEntries(new URLSearchParams(route.request().postData() ?? '')));
    await route.fulfill({ json: answers.shift(), headers: { 'access-control-allow-origin': '*' } });
  });
  return sent;
}

test('お問い合わせ: 誤りを知らせ、押したときだけ送り、送ったら消す', async ({ page }) => {
  const sent = await desk(page, [{ ok: false, error: 'server_error' }, { ok: true }]);
  await page.goto('/#/contact');
  const name = page.getByRole('textbox', { name: /^お名前/ });
  const email = page.getByRole('textbox', { name: /^メールアドレス/ });
  const message = page.getByRole('textbox', { name: /^内容/ });
  const send = page.getByRole('button', { name: '送信する' });

  await send.click();
  await expect(name).toBeFocused();
  await expect(page.getByText('お名前を入力してください')).toBeVisible();
  await expect(page.getByText('メールアドレスを入力してください')).toBeVisible();
  await expect(page.getByText('内容を入力してください')).toBeVisible();
  await expectNoA11yViolations(page);
  expect(sent).toEqual([]);

  await name.fill('むらびと');
  await expect(page.getByText('お名前を入力してください')).toHaveCount(0);
  await email.fill('mura@example.com');
  await page.getByRole('combobox', { name: 'お問い合わせの種類' }).selectOption('不具合');
  await message.fill('画面が止まりました');

  // 失敗したら、書いた内容を残す
  await send.click();
  await expect(page.getByRole('status')).toContainText('送信できませんでした');
  await expect(message).toHaveValue('画面が止まりました');
  await expectNoA11yViolations(page);

  await send.click();
  await expect(page.getByRole('status')).toContainText('お問い合わせを受け付けました');
  await expect(message).toHaveValue('');
  expect(sent[1]).toEqual({
    name: 'むらびと',
    email: 'mura@example.com',
    _gotcha: '',
    topic: 'Village Log：不具合',
    message: '画面が止まりました',
  });
  expect(sent).toHaveLength(2);
});
