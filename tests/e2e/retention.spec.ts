import { expect, test, type Page } from '@playwright/test';
import { daysAgo, game, putGames, putRecords } from './db';

/** 保存期間を過ぎた対局が、開いたときに自動で消える（STO-04。設計 9）。 */
const idsIn = (page: Page, store: string) =>
  page.evaluate(
    (name) =>
      new Promise<string[]>((resolve, reject) => {
        const open = indexedDB.open('village-log');
        open.onerror = () => reject(new Error(String(open.error)));
        open.onsuccess = () => {
          const r = open.result.transaction(name).objectStore(name).getAll();
          r.onsuccess = () => {
            open.result.close();
            resolve((r.result as { id: string; gameId?: string }[]).map((x) => x.gameId ?? x.id).sort());
          };
        };
      }),
    store,
  );

const ended = (id: string, days: number) =>
  game(id, { status: 'ended', winner: 'village', startedAt: daysAgo(days), endedAt: daysAgo(days) });

test('保存期間を過ぎて終わった対局だけが、次に開いたときに消える。戦績と途中の対局は残る', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByText('まだありません。')).toBeVisible();
  await putGames(page, [
    ended('over-90', 91),
    ended('within-90', 89),
    ended('new', 1),
    game('playing-old', { startedAt: daysAgo(400) }),
  ]);
  await putRecords(
    page,
    'utterances',
    ['over-90', 'within-90'].map((gameId) => ({
      id: `u-${gameId}`,
      gameId,
      day: 1,
      at: 1,
      speakerStatus: 'unknown',
    })),
  );
  await putRecords(page, 'soloStats', [{ role: 'seer', difficulty: 'normal', games: 4, wins: 2 }]);

  await page.reload();
  const past = page.getByRole('region', { name: '過去の対局' }).getByRole('listitem');
  await expect(past).toHaveCount(2);
  expect(await idsIn(page, 'games')).toEqual(['new', 'playing-old', 'within-90']);
  expect(await idsIn(page, 'utterances')).toEqual(['within-90']);
  expect(await idsIn(page, 'soloStats')).toHaveLength(1);
  await expect(page.getByRole('link', { name: 'ソロの対局を続ける' })).toBeVisible();

  // 設定で決めた期間で数える（長くすれば残り、短くすればその場で消える）
  await page.goto('/#/settings');
  const card = page.getByRole('region', { name: 'データ' });
  await expect(card).toContainText('次に開いたときに自動で消えます');
  const period = card.getByRole('combobox', { name: '対局の保存期間' });
  await period.selectOption('365');
  await expect(page.getByRole('status')).toContainText('保存期間を変えました');
  await putGames(page, [ended('within-365', 300)]);
  await page.reload();
  await expect(period).toHaveValue('365');
  expect(await idsIn(page, 'games')).toEqual(['new', 'playing-old', 'within-365', 'within-90']);
  await period.selectOption('30');
  await expect(page.getByRole('status')).toContainText('古い対局を2件消しました');
  expect(await idsIn(page, 'games')).toEqual(['new', 'playing-old']);
});
