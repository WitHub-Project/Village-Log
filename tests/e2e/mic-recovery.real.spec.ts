import { expect, test } from '@playwright/test';

/**
 * マイクが動かなくなったときの立て直し（UX-34）。`pnpm e2e:real` だけが走らせる。
 * iPhone で報告のある失敗を、音の部品を差し替えて起こす。
 */
test('マイクを開けない・音が届かないときに、理由を出し、次に押したときに使える', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    const w = window as unknown as { breakMic: 'hang' | 'reject' | 'once' | 'silent' | '' };
    w.breakMic = '';
    // eslint-disable-next-line @typescript-eslint/unbound-method -- this を付けて呼ぶ
    const { resume } = AudioContext.prototype;
    AudioContext.prototype.resume = function () {
      const how = w.breakMic;
      if (how === 'hang') return new Promise(() => undefined);
      if (how === 'reject' || how === 'once') {
        if (how === 'once') w.breakMic = '';
        return Promise.reject(new DOMException('Failed to start the audio device', 'InvalidStateError'));
      }
      return resume.call(this);
    };
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => {
      const s = await real(c);
      if (w.breakMic === 'silent') s.getAudioTracks().forEach((t) => (t.enabled = false));
      return s;
    };
  });
  const breakMic = (how: string) =>
    page.evaluate((h) => ((window as unknown as { breakMic: string }).breakMic = h), how);

  await page.goto('/#/real/new');
  await page.getByRole('radio', { name: /^記録係/ }).check();
  const inputs = page.getByRole('textbox', { name: /^席\d+.*の名前$/ });
  for (let i = 0; i < 9; i++) await inputs.nth(i).fill(`人${i + 1}`);
  await page.getByRole('button', { name: 'この村で始める' }).click();
  await page.getByRole('button', { name: 'モデルを保存して音声入力を始める' }).click();
  const talk = page.getByRole('button', { name: /^(押して話す|録音中)/ });
  await expect(talk).toBeEnabled({ timeout: 90_000 });

  /** 盤面へ移って戻る（マイクを閉じて、開き直す）。 */
  const reopen = async (how: string) => {
    await page.getByRole('link', { name: '盤面' }).click();
    await page.waitForTimeout(300);
    await breakMic(how);
    await page.goBack();
    await expect(talk).toBeEnabled();
  };
  const speak = async (ms: number) => {
    await talk.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    const b = (await talk.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(ms);
    await page.mouse.up();
  };
  const log = page.getByRole('list', { name: '発言のログ' });
  const failed = (why: RegExp) => expect(page.getByText(why).first()).toBeVisible({ timeout: 20_000 });
  const works = async (count: number) => {
    await speak(3500);
    await expect(log.getByText(/占い師/)).toHaveCount(count, { timeout: 20_000 });
  };

  await test.step('開き直しが1回失敗しても、そのまま使える', async () => {
    await reopen('once');
    await works(1);
  });
  await test.step('開けなければ、理由を出す', async () => {
    await reopen('reject');
    await speak(300);
    await failed(/音声入力を使えません（マイクを開けませんでした。InvalidStateError: Failed to start/);
    await breakMic('');
    await works(2);
  });
  await test.step('返事がなくても、止まったままにならない', async () => {
    await reopen('hang');
    await speak(300);
    await failed(/音声入力を使えません（マイクを開けませんでした。音の入口が動きません/);
    await breakMic('');
    await works(3);
  });
  await test.step('音が届かなければ知らせ、開き直す', async () => {
    await reopen('silent');
    await page.waitForTimeout(1000);
    await speak(1500);
    await failed(/音声入力を使えません（マイクの音が届いていません/);
    await breakMic('');
    // 知らせたあと、裏で開き直したマイクも無音なので、もう一度だけ失敗することがある
    await reopen('');
    await works(4);
  });
});
