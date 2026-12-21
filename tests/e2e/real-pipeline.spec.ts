import { expect, test } from '@playwright/test';

interface Timings {
  speech: number;
  understand: number;
  record: number;
  infer: number;
  total: number;
}
interface View {
  lines: { name: string; text: string; tags: string[] }[];
  pending: { factId: string; label: string }[];
  undoable: { factId: string; label: string }[];
  awaitingSpeaker: boolean;
  notice?: { kind: string; guide: boolean };
}

test('録音から表示まで: 台本の音声認識で中央値0.8秒以内、話者未定は4で止め、確定・確認待ち・聞き取れない（REAL-05）', async ({
  page,
}) => {
  await page.goto('/diagnostics/real-pipeline.html');
  const out = page.locator('#results');
  await expect(out).toHaveAttribute('data-done', /true|error/, { timeout: 60_000 });
  const r = JSON.parse((await out.textContent())!) as Record<string, unknown> & { error?: string };
  expect(r.error).toBeUndefined();

  // 1. 話者ありの CO は確信度0.95で自動で確定し、5秒の取り消しに出る
  const afterFirst = r['afterFirst'] as View;
  expect(afterFirst.lines.at(-1)).toMatchObject({ name: 'タク', text: '占い師COします' });
  expect(afterFirst.undoable.map((u) => u.label)).toContain('タク: 占い師CO');
  const afterUndo = r['afterUndo'] as View['undoable'];
  expect(afterUndo.map((u) => u.label)).not.toContain('タク: 占い師CO');
  expect(afterUndo.map((u) => u.label)).toContain('タク: 占い: ミオ 白');

  // 2. 話者未定は4で止め（事実なし）、席のタップで5から回す
  expect(r['unknownRelease']).toBeNull();
  const awaiting = r['awaiting'] as View;
  expect(awaiting.awaitingSpeaker).toBe(true);
  expect(awaiting.lines.at(-1)).toMatchObject({ name: '話者未定', tags: [] });
  const afterAssign = r['afterAssign'] as View;
  expect(afterAssign.awaitingSpeaker).toBe(false);
  expect(afterAssign.lines.at(-1)).toMatchObject({ name: 'ハル', text: '霊能COします' });
  expect(afterAssign.lines.filter((l) => l.name === '話者未定')).toHaveLength(0);

  // 3. 聞き取れない発言は推理に使わず、続いたら手入力を案内する
  expect(r['mishear1']).toEqual({ kind: 'mishear', guide: false });
  expect(r['mishear2']).toEqual({ kind: 'mishear', guide: true });

  // 4. 認識の信頼度が低い宣言は確認待ちに出し、1タップで確定できる
  const lowHeard = r['lowHeard'] as View;
  expect(lowHeard.pending.map((p) => p.label)).toContain('ガク: 騎士CO');
  expect(lowHeard.undoable.map((p) => p.label)).not.toContain('ガク: 騎士CO');
  const before = r['pendingBefore'] as View['pending'];
  const after = r['pendingAfter'] as View['pending'];
  expect(before.map((p) => p.label)).toContain('ガク: 騎士CO');
  expect(after.map((p) => p.label)).not.toContain('ガク: 騎士CO');
  expect(after).toHaveLength(before.length - 1);
  expect(r['summary']).toBe(true);
  expect(r['changes']).toBe(true);

  // 6. 再開: ログと確認待ちが戻り、次の発言は前の発言を上書きしない
  const reopened = r['reopened'] as View & { day: number };
  expect(reopened.lines).toHaveLength(15);
  expect(reopened.lines[0]).toMatchObject({ name: 'タク', text: '占い師COします' });
  expect(reopened.pending.map((p) => p.label)).toEqual(after.map((p) => p.label));
  expect(r['afterReopen']).toEqual({ before: 15, after: 16, lines: 16 });

  // 5. 指を離してから表示までの中央値（設計 5.1。予算 0.8秒）
  const totals = (r['totals'] as number[]).slice().sort((a, b) => a - b);
  expect(totals).toHaveLength(12);
  const median = (totals[5]! + totals[6]!) / 2;
  console.info(`real pipeline median ${median.toFixed(1)}ms`, r['last'] as Timings);
  expect(median).toBeLessThanOrEqual(800);
  expect(r['lines']).toBe(3 + 12);
});
