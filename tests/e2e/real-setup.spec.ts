import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './fixtures';

const NAMES = ['たく', 'あや', 'けん', 'みお', 'りく', 'ゆい', 'そう', 'はる', 'なな'];

test('リアルの村の設定: 構成・ルール・座席（時計回り）・モード・自分の役職と仲間、次のゲームに座席を引き継ぐ（REAL-03）', async ({
  page,
}) => {
  await page.goto('/#/real/new');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('リアルの村の設定');
  await expect(page.getByRole('combobox', { name: '構成' })).toHaveValue('v9');
  await expect(page.getByRole('radio', { name: /^支援/ })).toBeChecked();
  await expect(page.getByRole('radio', { name: '円卓' })).toBeChecked();
  const inputs = page.getByRole('textbox', { name: /^席\d+.*の名前$/ });
  await expect(inputs).toHaveCount(9);
  await expect(page.getByRole('textbox', { name: '席1（あなた）の名前' })).toBeVisible();
  await expect(page.getByTestId('seat-map').locator('[data-seat]')).toHaveCount(9);
  await expectNoA11yViolations(page);

  // 座席の図をタップすると、その席の名前に入れられる
  await page.getByTestId('seat-map').locator('[data-seat="3"]').click();
  await expect(page.getByRole('textbox', { name: '席3の名前' })).toBeFocused();

  for (let i = 0; i < NAMES.length; i++) await inputs.nth(i).fill(NAMES[i]!);
  await page.getByRole('textbox', { name: '読み（任意）' }).first().fill('タク');
  // 始めようとするまでは、まだ書いていない欄を誤りとして出さない（UX-11）
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: 'この村で始める' }).click();
  await expect(page.getByRole('alert')).toHaveText('あなたの役職を選んでください');
  await expect(page.getByRole('alert')).toBeInViewport();

  // 人狼なら仲間を選ぶ
  await page.getByRole('combobox', { name: '役職' }).selectOption('werewolf');
  await expect(page.getByRole('alert')).toHaveText('人狼の仲間を1人選んでください');
  await page.getByRole('checkbox', { name: 'みお' }).check();
  await expect(page.getByRole('alert')).toHaveCount(0);

  // ルールと形（ルールはたたんである。UX-20）
  await page.getByText('くわしいルール').click();
  await page.getByRole('checkbox', { name: '同じ人を続けて守ってよい' }).check();
  await page.getByRole('radio', { name: '長机' }).check();
  await expectNoA11yViolations(page);

  // 12人村にすると席が増え、入れた名前は残る
  await page.getByRole('combobox', { name: '構成' }).selectOption('v12');
  await expect(inputs).toHaveCount(12);
  await expect(inputs.nth(8)).toHaveValue('なな');
  // 名前は書かなくてもよいので、増えた席のことは言わない（UX-16）
  await expect(page.getByRole('alert')).toHaveText('人狼の仲間を2人選んでください');
  await expect(inputs.nth(9)).toHaveAttribute('placeholder', '10');
  await page.getByRole('combobox', { name: '構成' }).selectOption('v9');
  await expect(inputs).toHaveCount(9);
  await page.getByRole('combobox', { name: '役職' }).selectOption('werewolf');
  await page.getByRole('checkbox', { name: 'みお' }).check();
  // 構成を選び直すとルールはそのプリセットの値に戻る
  await expect(page.getByRole('checkbox', { name: '同じ人を続けて守ってよい' })).not.toBeChecked();
  await page.getByRole('checkbox', { name: '同じ人を続けて守ってよい' }).check();

  await page.getByRole('button', { name: 'この村で始める' }).click();
  await expect(page).toHaveURL(/#\/real\/[0-9a-f-]{36}$/);
  const id = /#\/real\/(.+)$/.exec(page.url())![1]!;

  // 盤面に座席の順で出る
  await page.goto(`/#/game/${id}/board`);
  await expect(page.getByRole('list', { name: 'プレイヤー' }).getByRole('listitem').first()).toContainText(
    'たく（あなた）',
  );
  await expect(page.getByRole('list', { name: 'プレイヤー' }).getByRole('listitem')).toHaveCount(9);

  // 次のゲーム: 座席・形・ルールは引き継ぎ、役職は選び直す
  await page.goto('/#/real/new');
  await expect(page.getByRole('textbox', { name: '席1（あなた）の名前' })).toHaveValue('たく');
  await expect(inputs.nth(8)).toHaveValue('なな');
  await expect(page.getByRole('radio', { name: '長机' })).toBeChecked();
  await page.getByText('くわしいルール').click();
  await expect(page.getByRole('checkbox', { name: '同じ人を続けて守ってよい' })).toBeChecked();
  await expect(page.getByRole('combobox', { name: '役職' })).toHaveValue('');

  // 記録係は役職を聞かない
  await page.getByRole('radio', { name: /^記録係/ }).check();
  await expect(page.getByRole('region', { name: 'あなたの役職' })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: '席1（最初の人）の名前' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

const dot = (page: Page, no: number) => page.getByTestId('seat-map').locator(`[data-seat="${no}"]`);
const center = async (l: Locator) => {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
/** 図を画面の中ほどに出し、席の動きが収まるのを待つ。 */
const settle = (page: Page) =>
  page.getByTestId('seat-map').evaluate(async (el) => {
    el.scrollIntoView({ block: 'center' });
    await Promise.allSettled(el.getAnimations({ subtree: true }).map((a) => a.finished));
  });
/** 席を、別の席のいる場所までドラッグする。 */
async function dragSeat(page: Page, from: number, to: number) {
  await settle(page);
  const a = await center(dot(page, from));
  const b = await center(dot(page, to));
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
}
/** 名前の欄の並び（手前から時計回り）の番号。 */
const order = (page: Page) =>
  page
    .getByRole('textbox', { name: /^席\d+.*の名前$/ })
    .evaluateAll((els) => els.map((e) => Number((e as HTMLInputElement).placeholder)));
/** 席がどれも、選んだ形の並びに重ならずに収まっている（円卓は同じ円の上、長机は2列、コの字は3辺）。 */
async function expectTidy(page: Page, n: number, shape: '円卓' | '長机' | 'コの字') {
  await expect
    .poll(async () => {
      const map = (await page.getByTestId('seat-map').boundingBox())!;
      const size = (await dot(page, 1).boundingBox())!.width;
      const at: { x: number; y: number }[] = [];
      for (let no = 1; no <= n; no++) {
        const c = await center(dot(page, no));
        at.push({ x: c.x - map.x - map.width / 2, y: c.y - map.y - map.height / 2 });
      }
      const gaps = at.flatMap((a, i) => at.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y)));
      const lines = (v: number[]) => new Set(v.map((x) => Math.round(x / 4))).size;
      const inShape = {
        円卓: () => {
          const r = at.map((p) => Math.hypot(p.x, p.y));
          return Math.max(...r) - Math.min(...r) < 1.5;
        },
        長机: () => lines(at.map((p) => p.y)) === 2,
        コの字: () => {
          const bottom = Math.max(...at.map((p) => p.y));
          return lines(at.filter((p) => p.y < bottom - 4).map((p) => p.x)) === 2;
        },
      }[shape]();
      return inShape && Math.min(...gaps) > size - 0.5;
    }, `${n}席の${shape}`)
    .toBe(true);
}

test('座席: ドラッグで席を動かすと、選んだ形の並びに自動で収まる。名前を書かない席は番号で始められる（UX-16）', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/real/new');
  await expect(dot(page, 9)).toHaveText('9');
  await page.getByRole('textbox', { name: '席2の名前' }).fill('あや');
  await expect(dot(page, 2)).toHaveText('あや');

  // あやを席5の場所へ。間の3・4・5は1つずつ詰め、離すと円卓の並びに収まる
  await dragSeat(page, 2, 5);
  expect(await order(page)).toEqual([1, 3, 4, 5, 2, 6, 7, 8, 9]);
  await expect(page.getByRole('textbox', { name: '席2の名前' })).toHaveValue('あや');
  await expectTidy(page, 9, '円卓');
  // 動かした後に、名前の欄へ移らない
  await expect(page.getByRole('textbox', { name: '席2の名前' })).not.toBeFocused();

  // あなたはいつも手前。あなたを動かすと、あなたから見た並びに回る
  await dragSeat(page, 1, 4);
  expect(await order(page)).toEqual([1, 5, 2, 6, 7, 8, 9, 3, 4]);
  await expect
    .poll(async () => {
      const map = (await page.getByTestId('seat-map').boundingBox())!;
      return Math.round(Math.abs((await center(dot(page, 1))).x - (map.x + map.width / 2)));
    })
    .toBeLessThanOrEqual(1);

  // 形を変えても並びはそのまま。15人でも重ならない
  for (const shape of ['長机', 'コの字', '円卓'] as const) {
    await page.getByRole('radio', { name: shape }).check();
    await expectTidy(page, 9, shape);
  }
  await page.getByRole('combobox', { name: '構成' }).selectOption('v15');
  await page.getByRole('radio', { name: '長机' }).check();
  await expectTidy(page, 15, '長机');
  expect(await order(page)).toEqual([1, 5, 2, 6, 7, 8, 9, 3, 4, 10, 11, 12, 13, 14, 15]);
  await page.getByRole('combobox', { name: '構成' }).selectOption('v9');
  await expectNoA11yViolations(page);

  // 人狼の仲間は、席を動かしても同じ人のまま
  await page.getByRole('combobox', { name: '役職' }).selectOption('werewolf');
  await page.getByRole('checkbox', { name: 'あや' }).check();
  await dragSeat(page, 2, 8);
  await expect(page.getByRole('checkbox', { name: 'あや' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: '席8' })).not.toBeChecked();

  // 書かなかった席は番号で出る
  await page.getByRole('button', { name: 'この村で始める' }).click();
  await expect(page).toHaveURL(/#\/real\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('button', { name: '1（★）' })).toBeVisible();
  await expect(page.getByRole('button', { name: '3', exact: true })).toBeVisible();
  const id = /#\/real\/(.+)$/.exec(page.url())![1]!;
  await page.goto(`/#/game/${id}/board`);
  const players = page.getByRole('list', { name: 'プレイヤー' }).getByRole('listitem');
  await expect(players.first()).toContainText('1（あなた）');
  await expect(players.nth(5)).toContainText('あや');

  // 次のゲームに並びも引き継ぐ
  await page.goto('/#/real/new');
  await expect(page.getByRole('textbox', { name: '席2の名前' })).toHaveValue('あや');
  expect(await order(page)).toEqual([1, 5, 6, 7, 8, 2, 9, 3, 4]);
});

test('名前を全部消す: 前のゲームから引き継いだ名前と読みを一度に消し、書き始めるまでは元に戻せる（UX-17）', async ({
  page,
}) => {
  await page.goto('/#/real/new');
  const inputs = page.getByRole('textbox', { name: /^席\d+.*の名前$/ });
  const reading = page.getByRole('textbox', { name: '読み（任意）' }).first();
  const clear = page.getByRole('button', { name: '名前を全部消す' });
  const undo = page.getByRole('button', { name: '元に戻す' });
  await expect(clear).toBeDisabled();
  for (let i = 0; i < NAMES.length; i++) await inputs.nth(i).fill(NAMES[i]!);
  await reading.fill('タク');
  await page.getByRole('radio', { name: /^記録係/ }).check();
  await page.getByRole('button', { name: 'この村で始める' }).click();
  await expect(page).toHaveURL(/#\/real\/[0-9a-f-]{36}$/);

  await page.goto('/#/real/new');
  await expect(inputs.nth(8)).toHaveValue('なな');
  await dragSeat(page, 2, 5);
  const values = () => inputs.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
  const names = await values();
  await clear.click();
  expect(await values()).toEqual(NAMES.map(() => ''));
  await expect(reading).toHaveValue('');
  await expect(clear).toBeDisabled();
  // 席の並びは残り、図は番号になる
  expect(await order(page)).toEqual([1, 3, 4, 5, 2, 6, 7, 8, 9]);
  await expect(dot(page, 2)).toHaveText('2');
  await expectNoA11yViolations(page);

  await undo.click();
  expect(await values()).toEqual(names);
  await expect(reading).toHaveValue('タク');
  await expect(undo).toHaveCount(0);

  // 書き始めたら、前の名前で上書きしない
  await clear.click();
  await page.getByRole('textbox', { name: '席3の名前' }).fill('さき');
  await expect(undo).toHaveCount(0);
  await page.getByRole('button', { name: 'この村で始める' }).click();
  await expect(page.getByRole('button', { name: 'さき' })).toBeVisible();
  await expect(page.getByRole('button', { name: '2', exact: true })).toBeVisible();
  // 次のゲームにも、消した後の名前を引き継ぐ
  await page.goto('/#/real/new');
  await expect(page.getByRole('textbox', { name: '席3の名前' })).toHaveValue('さき');
  await expect(page.getByRole('textbox', { name: '席2の名前' })).toHaveValue('');
});

test.describe('指での操作', () => {
  test.use({ hasTouch: true });
  test('席を指でドラッグしている間、ページは動かない（UX-16）', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', '指の動きを本物と同じ道すじで送れるのは Chromium だけ');
    await page.setViewportSize({ width: 390, height: 664 });
    await page.goto('/#/real/new');
    await settle(page);
    const a = await center(dot(page, 1));
    const b = await center(dot(page, 5));
    const before = await page.evaluate(() => window.scrollY);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] });
    await touch('touchStart', a);
    for (let i = 1; i <= 10; i++)
      await touch('touchMove', { x: a.x + ((b.x - a.x) * i) / 10, y: a.y + ((b.y - a.y) * i) / 10 });
    await touch('touchEnd');
    await expect.poll(() => order(page)).toEqual([1, 6, 7, 8, 9, 2, 3, 4, 5]);
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  });
});
