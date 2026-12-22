import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { game, putGames, putRecords } from './db';
import { expectNoA11yViolations } from './fixtures';

const v9 = (
  JSON.parse(readFileSync(new URL('../../content/regulations.v1.json', import.meta.url), 'utf8')) as {
    presets: { id: string; roles: object }[];
  }
).presets.find((p) => p.id === 'v9')!;
const NAMES = ['あなた', 'アリス', 'タク', 'ミオ', 'ケイ', 'レン', 'ハル', 'ガク', 'ヒナ'];

/** 見出しの行（入力欄のない所）から横に滑らせる。 */
async function swipe(page: Page, dx: number) {
  // 再読み込みでスクロールの位置が戻ることがある（Firefox）
  await page.evaluate(() => window.scrollTo(0, 0));
  const h = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
  // 見出しの右の余白から（文字の上で押すと選択になる）。画面の外に出ないようにする
  const vw = page.viewportSize()!.width;
  const x = Math.min(h.x + h.width - 10, dx > 0 ? vw - dx - 10 : vw);
  const y = h.y + h.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + 2, { steps: 4 });
  await page.mouse.move(x + dx, y + 4, { steps: 4 });
  await page.mouse.up();
}

test('盤面: CO 表・生死・人狼度（推定・根拠）・ライン候補・矛盾（UI-07）', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
  const id = 'board-real';
  await putGames(page, [game(id, { pillar: 'real', regulation: v9, you: 'p1' })]);
  await putRecords(
    page,
    'players',
    NAMES.map((name, i) => ({ gameId: id, id: `p${i + 1}`, name, seat: i })),
  );
  const facts = [
    { kind: 'co', by: 'p2', role: 'seer' },
    { kind: 'divine', by: 'p2', target: 'p3', result: 'black' },
    { kind: 'co', by: 'p4', role: 'seer' },
    { kind: 'divine', by: 'p4', target: 'p3', result: 'white' },
    { kind: 'relation', from: 'p3', to: 'p8', type: 'defend' },
    { kind: 'relation', from: 'p8', to: 'p3', type: 'defend' },
    { kind: 'execute', target: 'p5' },
  ];
  await putRecords(
    page,
    'facts',
    facts.map((f, i) => ({
      id: `f${i}`,
      gameId: id,
      day: 1,
      at: i,
      fact: { day: 1, ...f },
      status: 'confirmed',
    })),
  );
  await page.goto(`/#/game/${id}/board`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('盤面');

  const co = page.getByRole('region', { name: 'CO 表' }).getByRole('row');
  await expect(co).toHaveCount(3);
  await expect(co.nth(1)).toContainText('占い師');
  await expect(co.nth(1)).toContainText('アリス');
  await expect(co.nth(1)).toContainText('1日目 タク 黒');
  await expect(co.nth(2)).toContainText('1日目 タク 白');

  const people = page.getByRole('list', { name: 'プレイヤー' }).getByRole('listitem');
  await expect(people).toHaveCount(9);
  await expect(people.filter({ hasText: 'ケイ' })).toContainText('1日目に処刑');
  await expect(people.filter({ hasText: 'あなた（あなた）' }).getByRole('meter')).toHaveCount(0);
  await expect(page.getByRole('meter', { name: /の人狼度$/ })).toHaveCount(8);
  await expect(people.nth(2)).toContainText(/^タク生存(推定 \d+%|確定)/);
  await expect(page.getByText('人狼度は記録からの推定です（5%刻み）。')).toBeVisible();
  await expect(page.getByRole('region', { name: 'ライン候補' }).getByRole('listitem').first()).toContainText(
    ' と ',
  );
  await expect(page.getByRole('region', { name: '矛盾' })).toContainText('占い師COが2人');
  await expectNoA11yViolations(page);

  // 右へスワイプでプレイ画面へ
  await swipe(page, 200);
  await expect(page).toHaveURL(new RegExp(`#/real/${id}$`));
});

test('ソロの対戦モードの進行中は人狼度と矛盾を出さず、メモ欄。プレイ画面と左右のスワイプで行き来する', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
  const id = 'board-solo';
  await putRecords(page, 'settings', [
    {
      key: `soloSetup:${id}`,
      value: {
        id,
        regulation: v9,
        difficulty: 'easy',
        rounds: 3,
        mode: 'battle',
        yourRole: 'villager',
        characters: ['taku', 'ren', 'gaku', 'sou', 'kei', 'yuma', 'haru', 'hina'],
        seed: 7,
        lineIntervalMs: 0,
        autoTalk: false,
      },
    },
  ]);
  await page.goto(`/#/solo/${id}`);
  await expect(page.getByRole('region', { name: 'いまの状況' })).toContainText('1日目・議論');

  // 左へスワイプで盤面へ
  await swipe(page, -200);
  await expect(page).toHaveURL(new RegExp(`#/game/${id}/board$`));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('盤面');
  await expect(page.getByRole('meter')).toHaveCount(0);
  await expect(page.getByRole('region', { name: '矛盾' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'ライン候補' })).toHaveCount(0);
  const memo = page.getByRole('textbox', { name: 'メモ' });
  await memo.fill('タクの発言が気になる');
  await expectNoA11yViolations(page);
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'メモ' })).toHaveValue('タクの発言が気になる');

  // 右へスワイプで戻る
  await swipe(page, 200);
  await expect(page).toHaveURL(new RegExp(`#/solo/${id}$`));
  await expect(page.getByRole('region', { name: 'いまの状況' })).toContainText('1日目');
});
