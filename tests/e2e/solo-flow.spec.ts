import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { putRecords } from './db';
import { expectNoA11yViolations } from './fixtures';

const v9 = (
  JSON.parse(readFileSync(new URL('../../content/regulations.v1.json', import.meta.url), 'utf8')) as {
    presets: { id: string }[];
  }
).presets.find((p) => p.id === 'v9')!;

/** 決まった設定でソロを始める（UI-04 が置く設定と同じ形）。 */
async function start(page: Page, id: string, patch: Record<string, unknown> = {}) {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
  await putRecords(page, 'settings', [
    {
      key: `soloSetup:${id}`,
      value: {
        id,
        regulation: v9,
        difficulty: 'easy',
        rounds: 3,
        mode: 'battle',
        yourRole: 'seer',
        characters: ['taku', 'ren', 'gaku', 'sou', 'kei', 'yuma', 'haru', 'hina'],
        seed: 7,
        lineIntervalMs: 0,
        autoTalk: false,
        ...patch,
      },
    },
  ]);
  await page.goto(`/#/solo/${id}`);
  await expect(page.getByRole('region', { name: 'いまの状況' })).toContainText('1日目・議論');
}

const chat = (page: Page) => page.getByRole('list', { name: '議論のログ' });
const items = (page: Page) => chat(page).getByRole('listitem');

test('始めに役職の人数を見せ、ニックネームで呼ばれる（UX-08）', async ({ page }) => {
  await start(page, 'flow-roles', { nickname: 'まこ' });
  const roles = page.getByRole('region', { name: 'この村の役職（9人）' });
  await expect(roles).toBeVisible();
  await expect(roles.getByRole('listitem')).toHaveText([
    '村人 3人',
    '占い師 1人',
    '霊能者 1人',
    '騎士 1人',
    '人狼 2人',
    '狂人 1人',
  ]);
  await expect(roles).toContainText('人狼が2人まぎれています');
  await expect(page.getByRole('list', { name: 'プレイヤー' })).toContainText('まこ');
  await page.getByRole('button', { name: '疑う', exact: true }).click();
  await page.getByRole('dialog', { name: '誰を疑う？' }).getByRole('button', { name: 'レン' }).click();
  await expect(items(page).last()).toContainText('まこ');
  await expectNoA11yViolations(page);
});

test('質問の相手を選び、内容を書いて聞くと、相手がすぐ答える（UX-08）', async ({ page }) => {
  test.setTimeout(60_000);
  await start(page, 'flow-ask');
  await page.getByRole('button', { name: '質問', exact: true }).click();
  const who = page.getByRole('dialog', { name: '誰に質問する？' });
  await expect(who.getByRole('button', { name: 'みんな', exact: true })).toBeVisible();
  await who.getByRole('button', { name: 'ヤマト' }).click();

  const sheet = page.getByRole('dialog', { name: 'ヤマトさんへの質問' });
  await expect(sheet).toBeVisible();
  await expectNoA11yViolations(page);
  // 相手を選び直せる
  await sheet.getByRole('button', { name: '相手を選び直す' }).click();
  await page.getByRole('dialog', { name: '誰に質問する？' }).getByRole('button', { name: 'ヤマト' }).click();
  await sheet.getByRole('button', { name: '誰に投票する？' }).click();
  const body = sheet.getByRole('textbox', { name: '質問の内容' });
  await expect(body).toHaveValue('誰に投票するつもりですか？');
  await body.fill('いま誰に投票するつもりですか？');
  const before = await items(page).count();
  await sheet.getByRole('button', { name: '質問する' }).click();

  await expect(items(page).nth(before)).toContainText('ヤマトさん、いま誰に投票するつもりですか？');
  // みんなの話を聞くを押さなくても、ヤマトがすぐ答える（ラウンドは進まない）
  await expect(items(page).nth(before + 1)).toContainText('ヤマト');
  await expect(page.getByRole('region', { name: 'いまの状況' })).toContainText('1/3ラウンド');
  await expect(page.getByRole('button', { name: 'みんなの話を聞く' })).toBeEnabled();
});

test('みんなに質問すると、生きている全員が順に答える（UX-08）', async ({ page }) => {
  test.setTimeout(60_000);
  await start(page, 'flow-all');
  await page.getByRole('button', { name: '質問', exact: true }).click();
  await page
    .getByRole('dialog', { name: '誰に質問する？' })
    .getByRole('button', { name: 'みんな', exact: true })
    .click();
  const sheet = page.getByRole('dialog', { name: 'みんなへの質問' });
  await sheet.getByRole('textbox', { name: '質問の内容' }).fill('みんなは誰が怪しいと思う？');
  const before = await items(page).count();
  await sheet.getByRole('button', { name: '質問する' }).click();
  await expect(items(page).nth(before)).toContainText('みんなは誰が怪しいと思う？');
  await expect.poll(() => items(page).count()).toBeGreaterThanOrEqual(before + 9);
  await expect(page.getByRole('button', { name: 'みんなの話を聞く' })).toBeEnabled();
});

test('訂正で直前の発言を取り消し、書いた文は入力欄に戻る（UX-08）', async ({ page }) => {
  await start(page, 'flow-correct');
  const correct = page.getByRole('button', { name: '訂正', exact: true });
  // 訂正は、取り消せる発言があるときだけ、その下に出る（UX-11）
  await expect(correct).toHaveCount(0);

  await page.getByRole('button', { name: '疑う', exact: true }).click();
  await page.getByRole('dialog', { name: '誰を疑う？' }).getByRole('button', { name: 'レン' }).click();
  await expect(chat(page)).toContainText('レンさんが怪しいと思います');
  await expect(correct).toBeEnabled();
  await correct.click();
  await expect(chat(page)).not.toContainText('レンさんが怪しいと思います');
  await expect(correct).toHaveCount(0);

  const input = page.getByRole('textbox', { name: '自由に発言する' });
  await input.fill('ガクさんが怪しい');
  await page.getByRole('button', { name: '送る' }).click();
  await expect(chat(page)).toContainText('ガクさんが怪しい');
  await correct.click();
  await expect(chat(page)).not.toContainText('ガクさんが怪しい');
  await expect(input).toHaveValue('ガクさんが怪しい');

  // 取り消した発言は、開き直しても出ない
  await page.reload();
  await expect(page.getByRole('region', { name: 'いまの状況' })).toContainText('1日目・議論');
  await expect(chat(page)).not.toContainText('レンさんが怪しいと思います');
  await expect(chat(page)).not.toContainText('ガクさんが怪しい');
});

test('CPU の名前を変える前に始めた対局は、始めたときの名前のまま続ける（UX-32）', async ({ page }) => {
  await start(page, 'flow-renamed');
  const seats = page.getByRole('list', { name: 'プレイヤー' });
  await expect(seats).toContainText('ヤマト');
  await putRecords(page, 'players', [{ gameId: 'flow-renamed', id: 'p2', name: 'タク', seat: 1 }]);
  await page.reload();
  await expect(seats).toContainText('タク');
  await expect(seats).not.toContainText('ヤマト');
  await expect(seats).toContainText('レン');
});

test('ソロの設定でニックネームを決められる（UX-08）', async ({ page }) => {
  await page.goto('/#/solo/new');
  await page.getByText('くわしい設定').click();
  const nickname = page.getByRole('textbox', { name: 'あなたのニックネーム' });
  await expect(nickname).toHaveValue('');
  await nickname.fill('ヤマト');
  await expect(page.getByRole('alert')).toContainText(
    'ニックネームは CPU のキャラクターと違う名前にしてください',
  );
  await expect(page.getByRole('button', { name: '9人村で始める' })).toBeDisabled();
  await nickname.fill('まこ');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expectNoA11yViolations(page);
  await page.getByRole('button', { name: '9人村で始める' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ソロの対戦');
  await expect(page.getByRole('list', { name: 'プレイヤー' })).toContainText('まこ');
});

test('議論は発言ごとの吹き出しで、あなたの発言は右・CPU は左にずれ、新しい発言に合わせて下へ送る（UX-09）', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 760 });
  await start(page, 'flow-bubbles', { lineIntervalMs: 300 });
  await page.getByRole('button', { name: '疑う', exact: true }).click();
  await page.getByRole('dialog', { name: '誰を疑う？' }).getByRole('button', { name: 'レン' }).click();
  await expect(items(page).last()).toContainText('レンさんが怪しいと思います');
  const before = await items(page).count();
  await page.getByRole('button', { name: 'みんなの話を聞く' }).click();
  await expect.poll(() => items(page).count()).toBeGreaterThan(before + 3);
  await page.getByRole('button', { name: '話を止める' }).click();
  await expect(page.getByRole('button', { name: 'みんなの話を聞く' })).toBeEnabled();

  // あなたの吹き出しは右、CPU の吹き出しは左に寄る
  const list = (await chat(page).boundingBox())!;
  const mine = (await items(page)
    .nth(before - 1)
    .boundingBox())!;
  const cpu = (await items(page).nth(before).boundingBox())!;
  expect(list.x + list.width - (mine.x + mine.width)).toBeLessThan(2);
  expect(cpu.x - list.x).toBeLessThan(2);
  expect(mine.x).toBeGreaterThan(cpu.x + 20);

  // 議論の枠は、いちばん新しい発言が見える所まで下へ送られている
  const box = page.getByRole('region', { name: '議論' });
  await expect
    .poll(() => box.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight))
    .toBeLessThan(4);
  await expectNoA11yViolations(page);
});
