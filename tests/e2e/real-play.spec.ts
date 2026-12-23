import { expect, test, type Locator, type Page } from '@playwright/test';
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

test('投票の記録: 投票先を先に選び、投票した人をまとめて選ぶ。閉じずに続けて記録でき、入れ直せる（UX-16）', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await startVillage(page);
  await page.getByRole('button', { name: '投票へ' }).click();
  await record(page, '投票');
  const sheet = page.getByRole('dialog', { name: '投票を記録する' });
  const target = sheet.getByRole('combobox', { name: '投票先' });
  const voters = sheet.getByRole('group', { name: /^投票した人/ });
  const voter = (name: string) => voters.getByRole('button', { name: new RegExp(`^${name}`) });
  const save = sheet.getByRole('button', { name: '記録する' });
  // 投票先が上、投票した人が下
  expect((await target.boundingBox())!.y).toBeLessThan((await voters.boundingBox())!.y);
  await expect(voters.getByRole('button')).toHaveCount(9);
  await expect(sheet.getByRole('status')).toContainText('0/9人');

  await target.selectOption({ label: 'そう' });
  await expect(voter('そう')).toBeDisabled();
  await expect(save).toBeDisabled();
  for (const name of ['たく', 'あや', 'けん']) await voter(name).click();
  await voter('けん').click(); // 選び直し
  await expect(voter('あや')).toHaveAttribute('aria-pressed', 'true');
  await expect(voter('けん')).toHaveAttribute('aria-pressed', 'false');
  await expectNoA11yViolations(page);
  await save.click();

  // 閉じずに、次の投票先から続ける
  await expect(sheet.getByRole('status')).toContainText('2/9人');
  await expect(target).toHaveValue('');
  await expect(voter('たく')).toHaveText('たく→ そう');
  await expect(voter('たく')).toHaveAttribute('aria-pressed', 'false');
  await target.selectOption({ label: 'あや' });
  for (const name of ['そう', 'けん', 'たく']) await voter(name).click();
  await save.click();
  // たくは入れ直したので、後の票になる
  await expect(voter('たく')).toHaveText('たく→ あや');
  await expect(sheet.getByRole('status')).toContainText('4/9人');
  await sheet.getByRole('button', { name: '閉じる' }).click();
  await expect(sheet).toHaveCount(0);

  const log = page.getByRole('list', { name: '発言のログ' });
  await expect(log).toContainText('たく・あや: 投票: そう');
  await expect(log).toContainText('そう・けん・たく: 投票: あや');

  // 開き直しても、記録した票と行は同じ
  await page.reload();
  await expect(log).toContainText('そう・けん・たく: 投票: あや');
  await record(page, '投票');
  await expect(sheet.getByRole('status')).toContainText('4/9人');
  await expect(voter('あや')).toHaveText('あや→ そう');
});

test('アドバイスは3つとも、中を送らずに見える。「話す」のボタンも下の帯に隠れない（UX-16）', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await startVillage(page);
  const notices = page.getByRole('region', { name: '通知' });
  await expect(notices.locator('p')).toHaveCount(3);
  await expect(page.getByRole('button', { name: /押して話す/ })).toBeEnabled();
  // Safari の下のバーが出た高さ（664px）でも、送らずに全部入る
  expect(await notices.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(0);
  await page.evaluate(() => document.querySelector('[data-game]')!.scrollIntoView({ block: 'start' }));
  const talk = (await page.getByRole('button', { name: /押して話す/ }).boundingBox())!;
  const dock = (await page.getByRole('button', { name: '投票へ' }).boundingBox())!;
  expect(talk.y + talk.height).toBeLessThanOrEqual(dock.y);
});

/** ボタンの文字が、上下左右ともボタンの真ん中にある（1px まで）。 */
async function expectCentered(button: Locator) {
  const off = await button.evaluate((el) => {
    const text = document.createRange();
    text.selectNodeContents(el);
    const t = text.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    return { x: t.x + t.width / 2 - b.x - b.width / 2, y: t.y + t.height / 2 - b.y - b.height / 2 };
  });
  expect(Math.abs(off.x), `左右のずれ ${off.x}`).toBeLessThanOrEqual(1);
  expect(Math.abs(off.y), `上下のずれ ${off.y}`).toBeLessThanOrEqual(1);
}

test('円で投票: 投票の段階では、円の名前を押すだけで投票先と投票した人を選び、続けて記録できる（UX-17）', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await startVillage(page);
  const circle = page.getByRole('group', { name: '円で投票' });
  const name = (n: string) => circle.getByRole('button', { name: new RegExp(`^${n}`) });
  const hint = circle.getByRole('status');
  const talk = page.getByRole('button', { name: /押して話す/ });
  await expect(talk).toBeEnabled();
  await expect(circle).toHaveCount(0);
  await page.getByRole('button', { name: '投票へ' }).click();
  await expect(hint).toContainText('投票先の名前を押してください');
  await expect(circle.getByRole('button', { name: '投票先を選ぶ' })).toBeDisabled();
  await expectCentered(circle.getByRole('button', { name: '投票先を選ぶ' }));

  // Safari の下のバーが出た高さ（664px）でも、円の名前が全部、下の帯に隠れない
  await page.evaluate(() => document.querySelector('[data-game]')!.scrollIntoView({ block: 'start' }));
  const dock = (await page.getByRole('button', { name: '夜へ' }).boundingBox())!;
  for (const n of NAMES) {
    const b = (await name(n).boundingBox())!;
    expect(b.y + b.height, n).toBeLessThanOrEqual(dock.y);
  }

  // 投票先 → 投票した人（何人でも・選び直せる） → 真ん中の「記録する」
  await name('そう').click();
  await expect(name('そう')).toHaveAccessibleName('そう 投票先');
  await expect(hint).toContainText('そうに投票した人を押してください');
  await expect(circle.getByRole('button', { name: '投票した人を選ぶ' })).toBeDisabled();
  await expectCentered(circle.getByRole('button', { name: '投票した人を選ぶ' }));
  for (const n of ['たく', 'あや', 'けん', 'けん']) await name(n).click();
  await expect(name('あや')).toHaveAttribute('aria-pressed', 'true');
  await expect(name('けん')).toHaveAttribute('aria-pressed', 'false');
  await expectCentered(circle.getByRole('button', { name: /^記録する/ }));
  await expectNoA11yViolations(page);
  await circle.getByRole('button', { name: /^記録する/ }).click();

  // そのまま次の投票先へ。記録した人には投票先が出る
  await expect(hint).toContainText('2/9人');
  await expect(name('あや')).toHaveAccessibleName('あや →そう');
  await expect(name('あや')).toHaveAttribute('aria-pressed', 'false');
  // 投票先の選び直し
  await name('みお').click();
  await name('りく').click();
  await name('みお').click();
  await expect(hint).toContainText('投票先の名前を押してください');
  // たくは入れ直すと、後の票になる
  await name('あや').click();
  for (const n of ['そう', 'たく']) await name(n).click();
  await circle.getByRole('button', { name: /^記録する/ }).click();
  await expect(name('たく')).toHaveAccessibleName('たく ★ →あや');
  await expect(hint).toContainText('3/9人');
  const log = page.getByRole('list', { name: '発言のログ' });
  await expect(log).toContainText('たく・あや: 投票: そう');
  await expect(log).toContainText('そう・たく: 投票: あや');
  await expectNoA11yViolations(page);

  // 投票の間も声で話せて、投票に戻れる
  await page.getByRole('button', { name: '声で話す' }).click();
  await expect(talk).toBeEnabled();
  await speakTo(page, 'けん');
  await expect(log).toContainText('占い師COします');
  await expect(talk).toBeVisible();
  await page.getByRole('button', { name: '投票に戻る' }).click();
  await expect(name('たく')).toHaveAccessibleName('たく ★ →あや');

  // 開き直しても票は残る。亡くなった人は選べず、次の日の投票は空から
  await page.reload();
  await expect(hint).toContainText('3/9人');
  await record(page, '処刑');
  const ex = page.getByRole('dialog', { name: '処刑を記録する' });
  await ex.getByRole('combobox', { name: '処刑された人' }).selectOption({ label: 'そう' });
  await ex.getByRole('button', { name: '記録する' }).click();
  await expect(name('そう')).toBeDisabled();
  await page.getByRole('button', { name: '夜へ' }).click();
  await expect(circle).toHaveCount(0);
  await page.getByRole('button', { name: '2日目の朝へ' }).click();
  await page.getByRole('button', { name: '投票へ' }).click();
  await expect(hint).toContainText('0/8人');

  // 音声入力をオフにしても、円で投票できる
  await withRealSettings(page, (sheet) => sheet.getByRole('checkbox', { name: '音声入力' }).uncheck());
  await expect(page.getByRole('button', { name: '声で話す' })).toHaveCount(0);
  await name('りく').click();
  await name('ゆい').click();
  await circle.getByRole('button', { name: /^記録する/ }).click();
  await expect(name('ゆい')).toHaveAccessibleName('ゆい →りく');
});

test('円で投票の訂正: 選んでいる途中は1つ前に戻し、記録した票は1人ずつ直すか消せる（UX-19）', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await startVillage(page);
  await page.getByRole('button', { name: '投票へ' }).click();
  const circle = page.getByRole('group', { name: '円で投票' });
  const name = (n: string) => circle.getByRole('button', { name: new RegExp(`^${n}`) });
  const hint = circle.getByRole('status');
  const center = (n: string) => circle.getByRole('button', { name: n, exact: true });
  const correct = page.getByRole('button', { name: '訂正', exact: true });
  const quit = page.getByRole('button', { name: '訂正をやめる' });
  const log = page.getByRole('list', { name: '発言のログ' });

  // 何も選んでいなければ押せない。円の下にあり、下の帯に隠れない
  await expect(correct).toBeDisabled();
  await page.evaluate(() => document.querySelector('[data-game]')!.scrollIntoView({ block: 'start' }));
  const dock = (await page.getByRole('button', { name: '夜へ' }).boundingBox())!;
  const box = (await correct.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(dock.y);

  // 1. 選んでいる途中: 最後に選んだ名前から1つずつ戻る
  for (const n of ['そう', 'たく', 'あや', 'けん']) await name(n).click();
  await correct.click();
  await expect(name('けん')).toHaveAttribute('aria-pressed', 'false');
  await expect(name('あや')).toHaveAttribute('aria-pressed', 'true');
  await center('記録する 2人').click();
  await expect(hint).toContainText('2/9人');
  await name('りく').click();
  await correct.click();
  await expect(hint).toContainText('投票先の名前を押してください');

  // 2. 記録した票: 直す人 → 正しい投票先 → 「直す」
  await correct.click();
  await expect(hint).toContainText('票を直す人の名前を押してください');
  await expect(name('けん')).toBeDisabled(); // 票のない人は選べない
  await expect(center('直す人を選ぶ')).toBeDisabled();
  await expectCentered(center('直す人を選ぶ'));
  await name('あや').click();
  await expect(name('あや')).toHaveAccessibleName('あや →そう 直す人');
  await expect(name('そう')).toBeDisabled(); // 今の投票先
  await expect(hint).toContainText('あやの正しい投票先を押してください');
  await expectCentered(center('票を消す'));
  await expectNoA11yViolations(page);
  await name('りく').click();
  await expect(hint).toContainText('あやの票を そう → りく に直します');
  await expectCentered(center('直す'));
  await expectNoA11yViolations(page);
  await center('直す').click();
  await expect(name('あや')).toHaveAccessibleName('あや →りく');
  await expect(name('たく')).toHaveAccessibleName('たく ★ →そう');
  await expect(hint).toContainText('2/9人');
  await expect(log).toContainText('たく: 投票: そう');
  await expect(log).toContainText('あや: 投票: りく');
  await expect(log).not.toContainText('たく・あや');

  // 3. やめると、票はそのまま
  await correct.click();
  await name('たく').click();
  await quit.click();
  await expect(hint).toContainText('2/9人');

  // 4. 処刑を記録した後でも、処刑された人への票に直せる
  await record(page, '処刑');
  const ex = page.getByRole('dialog', { name: '処刑を記録する' });
  await ex.getByRole('combobox', { name: '処刑された人' }).selectOption({ label: 'そう' });
  await ex.getByRole('button', { name: '記録する' }).click();
  await expect(name('そう')).toBeDisabled();
  await correct.click();
  await name('あや').click();
  await name('そう').click();
  await center('直す').click();
  await expect(name('あや')).toHaveAccessibleName('あや →そう');

  // 5. 投票先を選ばなければ、票を消す。開き直しても同じ
  await correct.click();
  await name('たく').click();
  await center('票を消す').click();
  await expect(name('たく')).toHaveAccessibleName('たく ★');
  await expect(hint).toContainText('1/8人');
  await expect(log).not.toContainText('たく: 投票');
  await page.reload();
  await expect(hint).toContainText('1/8人');
  await expect(name('あや')).toHaveAccessibleName('あや →そう');
  await expect(log).toContainText('あや: 投票: そう');
  await expect(log).not.toContainText('りく');
});

test('円で投票: 話した人が決まっていない発言があれば、先に席のタップを待つ（UX-17）', async ({ page }) => {
  await startVillage(page);
  const c = (await page.getByRole('button', { name: /押して話す/ }).boundingBox())!;
  await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
  await page.mouse.down();
  await expect(page.getByRole('button', { name: /録音中/ })).toBeVisible();
  await page.mouse.up();
  const hint = page.getByText('話した人の席をタップしてください。');
  await expect(hint).toBeVisible();
  await page.getByRole('button', { name: '投票へ' }).click();
  await expect(hint).toBeVisible();
  await seat(page, 'あや').click();
  await expect(page.getByRole('list', { name: '発言のログ' })).toContainText('占い師CO');
  await expect(page.getByRole('group', { name: '円で投票' })).toBeVisible();
});

test('席の印と、夜の円: 名乗りと白黒を席に出し、夜は襲撃された人を押して朝へ進む（UX-20）', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await startVillage(page);
  const steps = page.getByRole('list', { name: '1日の流れ' });
  const status = page.getByRole('region', { name: 'いまの状況' });
  await expect(steps.locator('[aria-current="step"]')).toHaveText('議論');

  // 確認の札が出ても、円は動かない
  const talk = page.getByRole('button', { name: /押して話す/ });
  await expect(talk).toBeEnabled();
  const y = async () => Math.round((await talk.boundingBox())!.y);
  await talk.scrollIntoViewIfNeeded();
  const before = await y();
  await speakTo(page, 'あや');
  await expect(page.getByRole('group', { name: '自動で確定: あや: 占い師CO' })).toBeVisible();
  expect(Math.abs((await y()) - before)).toBeLessThanOrEqual(1);

  // 名乗りと白黒が席に出る。確認待ちの名乗りは、確定するまで出さない
  await expect(seat(page, 'あや')).toHaveAccessibleName(/占い師CO/);
  await speakTo(page, 'けん');
  const pending = page.getByRole('group', { name: '確認: けん: 騎士CO' });
  await expect(pending).toBeVisible();
  await expect(seat(page, 'けん')).not.toHaveAccessibleName(/騎士CO/);
  await pending.getByRole('button', { name: '確定' }).click();
  await expect(seat(page, 'けん')).toHaveAccessibleName(/騎士CO/);
  await record(page, '占い結果');
  const sheet = page.getByRole('dialog', { name: '占い結果を記録する' });
  await sheet.getByRole('combobox', { name: '結果を出した人' }).selectOption({ label: 'あや' });
  await sheet.getByRole('combobox', { name: '対象' }).selectOption({ label: 'そう' });
  await sheet.getByRole('radio', { name: '黒' }).check();
  await sheet.getByRole('button', { name: '記録する' }).click();
  await expect(seat(page, 'そう')).toHaveAccessibleName(/黒/);
  await expectNoA11yViolations(page);

  // 投票の間、アドバイスは1行にたたみ、押すと読める
  await page.getByRole('button', { name: '投票へ' }).click();
  await expect(steps.locator('[aria-current="step"]')).toHaveText('投票');
  await page.getByRole('button', { name: /^アドバイス/ }).click();
  const advice = page.getByRole('dialog', { name: 'アドバイス' });
  await expect(advice.locator('p').first()).toBeVisible();
  await expectNoA11yViolations(page);
  await advice.getByRole('button', { name: '閉じる' }).click();

  // 夜: 円の名前を押し、真ん中のボタンで朝へ。もう一度押すと選び直せる
  await page.getByRole('button', { name: '夜へ' }).click();
  const night = page.getByRole('group', { name: '円で襲撃を記録' });
  const name = (n: string) => night.getByRole('button', { name: new RegExp(`^${n}`) });
  await expect(steps.locator('[aria-current="step"]')).toHaveText('夜');
  await expectCentered(night.getByRole('button', { name: /^襲撃なし/ }));
  await page.evaluate(() => document.querySelector('[data-game]')!.scrollIntoView({ block: 'start' }));
  const dock = (await page.getByRole('button', { name: '2日目の朝へ' }).boundingBox())!;
  for (const n of NAMES) {
    const b = (await name(n).boundingBox())!;
    expect(b.y + b.height, n).toBeLessThanOrEqual(dock.y);
  }
  await name('りく').click();
  await name('りく').click();
  await expect(night.getByRole('status')).toContainText('襲撃された人を押してください');
  await name('ゆい').click();
  await expect(night.getByRole('status')).toContainText('ゆいが襲撃されました');
  await expectNoA11yViolations(page);
  await night.getByRole('button', { name: /^記録する/ }).click();
  await expect(status).toContainText('2日目・議論');
  await expect(seat(page, 'ゆい')).toBeDisabled();
  await expect(seat(page, 'ゆい')).toHaveAccessibleName(/死亡・襲撃/);
  const log = page.getByRole('list', { name: '発言のログ' });
  await expect(log).toContainText('襲撃: ゆい');

  // 襲撃のない朝。夜でも声で話せて、戻れる
  await page.getByRole('button', { name: '投票へ' }).click();
  await page.getByRole('button', { name: '夜へ' }).click();
  await page.getByRole('button', { name: '声で話す' }).click();
  await expect(talk).toBeEnabled();
  await page.getByRole('button', { name: '襲撃の記録に戻る' }).click();
  await night.getByRole('button', { name: /^襲撃なし/ }).click();
  await expect(status).toContainText('3日目・議論');

  // 開き直しても、印と日は同じ
  await page.reload();
  await expect(status).toContainText('3日目・議論');
  await expect(seat(page, 'あや')).toHaveAccessibleName(/占い師CO/);
  await expect(seat(page, 'ゆい')).toHaveAccessibleName(/死亡・襲撃/);
});

test('15人の村: どの形でも席が重ならず、円の名前が下の帯に隠れない（UX-20）', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 745 });
  for (const shape of ['円卓', '長机', 'コの字']) {
    await page.goto('/#/real/new');
    await page.getByRole('radio', { name: shape }).check();
    await page.getByRole('radio', { name: /^記録係/ }).check();
    await page.getByRole('combobox', { name: '構成' }).selectOption('v15');
    await page.getByRole('button', { name: 'この村で始める' }).click();
    const seats = page.locator('[data-game] [data-seat]');
    await expect(seats).toHaveCount(15);
    const boxes = await seats.evaluateAll((els) =>
      els.map((e) => {
        const b = e.getBoundingClientRect();
        return { x: b.x + b.width / 2, y: b.y + b.height / 2, size: b.width, right: b.right, left: b.left };
      }),
    );
    for (const [i, a] of boxes.entries()) {
      expect(a.left, `${shape} ${i + 1} の左`).toBeGreaterThanOrEqual(0);
      expect(a.right, `${shape} ${i + 1} の右`).toBeLessThanOrEqual(390);
      for (const b of boxes.slice(i + 1))
        expect(Math.hypot(a.x - b.x, a.y - b.y), `${shape} の席の間`).toBeGreaterThanOrEqual(a.size);
    }
  }
});
