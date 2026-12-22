import { expect, test, type Page } from '@playwright/test';
import { putRecords } from './db';
import { expectNoA11yViolations, expectSteadyBottom, record, withRealSettings } from './fixtures';

const NAMES = ['たく', 'あや', 'けん', 'みお', 'りく', 'ゆい', 'そう', 'はる', 'なな'];
const seg = (text: string, confidence = 0.95) => ({ text, confidence, startMs: 0, endMs: 900 });
const say = (text: string, confidence?: number) => ({
  segments: [seg(text, confidence)],
  final: seg(text, confidence),
});

async function startVillage(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
  await putRecords(page, 'settings', [
    {
      key: 'e2eSpeechScript',
      value: [say('占い師COします'), say('騎士COします', 0.7), { segments: [], final: null }],
    },
  ]);
  await page.goto('/#/real/new');
  const inputs = page.getByRole('textbox', { name: /^席\d+.*の名前$/ });
  await expect(inputs).toHaveCount(9);
  for (let i = 0; i < NAMES.length; i++) await inputs.nth(i).fill(NAMES[i]!);
  await page.getByRole('combobox', { name: '役職' }).selectOption('werewolf');
  await page.getByRole('checkbox', { name: 'みお' }).check();
  await page.getByRole('button', { name: 'この村で始める' }).click();
  await expect(page).toHaveURL(/#\/real\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('リアルの村');
}

const seat = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name}`) });

/** 中央ボタンから席の方向へ滑らせて話す（離すまでに確かめる処理を挟める）。 */
async function speakTo(page: Page, name: string, whileHeld?: () => Promise<void>) {
  await page.getByRole('button', { name: /押して話す/ }).scrollIntoViewIfNeeded();
  const c = (await page.getByRole('button', { name: /押して話す/ }).boundingBox())!;
  const t = (await seat(page, name).boundingBox())!;
  const cx = c.x + c.width / 2;
  const cy = c.y + c.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + (t.x + t.width / 2 - cx) * 0.6, cy + (t.y + t.height / 2 - cy) * 0.6, {
    steps: 6,
  });
  await whileHeld?.();
  await page.mouse.up();
}

test('リアルのプレイ画面: 録音から記録・確認待ち・聞き取れない・手入力・生死と日の管理、役職は★だけ（REAL-06）', async ({
  page,
}) => {
  await startVillage(page);
  const status = page.getByRole('region', { name: 'いまの状況' });
  await expect(status).toContainText('1日目・議論');
  await expect(status).toContainText('支援');
  // 役職名は出さず、自分の席に★
  await expect(seat(page, 'たく')).toHaveAccessibleName('たく（★）');
  await expect(page.getByText(/あなたは人狼/)).toHaveCount(0);
  await expectNoA11yViolations(page);

  // 1. 方向スワイプで話す。録音中は「端末内で処理中・保存しません」
  await speakTo(page, 'あや', async () => {
    await expect(page.getByRole('status').filter({ hasText: '端末内で処理中・保存しません' })).toBeVisible();
  });
  const log = page.getByRole('list', { name: '発言のログ' });
  await expect(log).toContainText('あや');
  await expect(log).toContainText('占い師COします');
  const auto = page.getByRole('group', { name: '自動で確定: あや: 占い師CO' });
  await expect(auto.getByRole('button', { name: '取り消す' })).toBeVisible();

  // 2. 認識の信頼度が低い宣言は確認待ち。1タップで確定
  await speakTo(page, 'けん');
  const pending = page.getByRole('group', { name: '確認: けん: 騎士CO' });
  await expect(pending).toBeVisible();
  await pending.getByRole('button', { name: '確定' }).click();
  await expect(pending).toHaveCount(0);

  // 3. 聞き取れない
  await speakTo(page, 'りく');
  await expect(page.getByRole('alert')).toHaveText('聞き取れませんでした');

  // 通知は同時に3件まで
  const notices = page.getByRole('region', { name: '通知' });
  expect(await notices.locator('p').count()).toBeLessThanOrEqual(4);

  // 4. 手入力（F-06）: 占い結果と処刑
  await record(page, '占い結果');
  const sheet = page.getByRole('dialog', { name: '占い結果を記録する' });
  await sheet.getByRole('combobox', { name: '結果を出した人' }).selectOption({ label: 'あや' });
  await sheet.getByRole('combobox', { name: '対象' }).selectOption({ label: 'そう' });
  await sheet.getByRole('radio', { name: '黒' }).check();
  await expectNoA11yViolations(page);
  await sheet.getByRole('button', { name: '記録する' }).click();
  await expect(log).toContainText('手入力');
  await expect(log).toContainText('あや: 占い: そう 黒');

  // 5. 段階と生死（F-07）
  await page.getByRole('button', { name: '投票へ' }).click();
  await expect(status).toContainText('1日目・投票');
  await record(page, '処刑');
  const ex = page.getByRole('dialog', { name: '処刑を記録する' });
  await ex.getByRole('combobox', { name: '処刑された人' }).selectOption({ label: 'そう' });
  await ex.getByRole('button', { name: '記録する' }).click();
  await expect(seat(page, 'そう')).toBeDisabled();
  await expect(seat(page, 'そう')).toHaveAccessibleName(/死亡/);
  await page.getByRole('button', { name: '夜へ' }).click();
  await expect(status).toContainText('1日目・夜');
  await page.getByRole('button', { name: '2日目の朝へ' }).click();
  await expect(status).toContainText('2日目・議論');

  // 6. 音声入力をオフにすると中央ボタンは止まり、手入力だけで使える
  await withRealSettings(page, (sheet) => sheet.getByRole('checkbox', { name: '音声入力' }).uncheck());
  await expect(page.getByRole('button', { name: '音声入力はオフ' })).toBeDisabled();

  // 保存が終わるのを待つ
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<unknown>((resolve) => {
            const o = indexedDB.open('village-log');
            o.onsuccess = () => {
              const r = o.result.transaction('settings').objectStore('settings').get('voiceInput');
              r.onsuccess = () => {
                resolve((r.result as { value?: unknown } | undefined)?.value);
                o.result.close();
              };
            };
          }),
      ),
    )
    .toBe(false);

  // 7. 再読み込みで続きから
  await page.reload();
  await expect(status).toContainText('2日目・議論');
  await expect(seat(page, 'そう')).toBeDisabled();
  await expect(log).toContainText('占い: そう 黒');
  await withRealSettings(page, async (sheet) => {
    await expect(sheet.getByRole('checkbox', { name: '音声入力' })).not.toBeChecked();
  });
  await expectNoA11yViolations(page);

  // 8. 設定画面: 音声入力のオン・オフと、自動で選んだ方式
  await page.goto('/#/settings');
  const voice = page.getByRole('region', { name: '音声入力' });
  await expect(voice.getByRole('checkbox', { name: 'リアルの村で音声入力を使う' })).not.toBeChecked();
  await expect(voice).toContainText(
    /音声認識の方式: (端末内の音声認識|小型 Whisper（端末内）)（自動で選びました）/,
  );
  await voice.getByRole('checkbox', { name: 'リアルの村で音声入力を使う' }).check();
  await expect(page.getByRole('status').filter({ hasText: '音声入力をオンにしました' })).toBeVisible();
});

test('記録係モードの村は「記録係」と出し、あなたの席を置かない', async ({ page }) => {
  await page.goto('/#/real/new');
  const inputs = page.getByRole('textbox', { name: /^席\d+.*の名前$/ });
  await page.getByRole('radio', { name: /^記録係/ }).check();
  for (let i = 0; i < NAMES.length; i++) await inputs.nth(i).fill(NAMES[i]!);
  await page.getByRole('button', { name: 'この村で始める' }).click();
  await expect(page.getByRole('region', { name: 'いまの状況' })).toContainText('記録係');
  await expect(page.getByRole('button', { name: /★/ })).toHaveCount(0);
});

test('音声認識のエンジンがない端末では、音声入力は使えないと出して手入力で続けられる（REAL-11 まで）', async ({
  page,
}) => {
  await page.goto('/#/real/new');
  await page.getByRole('radio', { name: /^記録係/ }).check();
  const inputs = page.getByRole('textbox', { name: /^席\d+.*の名前$/ });
  for (let i = 0; i < 9; i++) await inputs.nth(i).fill(`人${i + 1}`);
  await page.getByRole('button', { name: 'この村で始める' }).click();
  const controls = page.getByRole('region', { name: '操作' });
  await expect(controls).toContainText(
    '音声入力は使えません（この端末で使える音声認識のエンジンがまだありません）',
  );
  await expect(controls.getByRole('checkbox', { name: '音声入力' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '音声入力はオフ' })).toBeDisabled();
  await expect(
    controls.getByRole('group', { name: '手入力' }).getByRole('button', { name: 'CO' }),
  ).toBeEnabled();
});

test('リアルのプレイ画面でも跳ね返りを止め、Safari の下のバーが動いてもページの下端がずれない（UX-13）', async ({
  page,
}) => {
  await startVillage(page);
  await expect(page.getByRole('button', { name: /押して話す/ })).toBeEnabled();
  const bounce = () => page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorY);
  await expect.poll(bounce).toBe('none');
  await expectSteadyBottom(page);
  await page.getByRole('link', { name: 'ホームへ' }).click();
  await expect.poll(bounce).not.toBe('none');
});
