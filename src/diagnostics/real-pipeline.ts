import { openReal } from '@app/real/open';
import { loadRealSetup, startRealSetup } from '@app/real/start';
import { appDb } from '@app/shell';

const countUtterances = async (id: string) => (await appDb()).utterances.where('gameId').equals(id).count();

/**
 * 録音から表示まで（REAL-05。tests/e2e/real-pipeline.spec.ts が読む）。台本の音声認識で、
 * 本物の brain Worker と IndexedDB を通す。本番には含めない。
 */
const NAMES = ['あなた', 'タク', 'レン', 'ミオ', 'ケイ', 'ハル', 'ガク', 'ヒナ', 'ソウ'];
const seg = (text: string, confidence = 0.92) => ({ text, confidence, startMs: 0, endMs: 900 });
const say = (text: string, confidence?: number) => ({
  segments: [seg(text, confidence)],
  final: seg(text, confidence),
});
const TIMED: [number, string][] = [
  [1, 'ミオは白でした'],
  [2, 'ケイが怪しいと思う'],
  [3, 'タクさんを信じます'],
  [4, '霊能者COします'],
  [5, 'ガクに投票します'],
  [6, 'レンさんはどう思いますか'],
  [7, 'ヒナは人狼だと思う'],
  [8, 'ソウさんが怪しい'],
  [1, '今日はハルを吊りたい'],
  [2, 'ミオさんに質問です'],
  [3, 'ケイは村人だと思う'],
  [5, 'タクの占いは本物だと思う'],
];

async function run() {
  const { options, initial } = await loadRealSetup();
  const started = await startRealSetup(
    { ...initial, seats: NAMES.map((name) => ({ name })), yourRole: 'villager' },
    options,
  );
  if (!started.ok || !started.id) throw new Error('始められない');
  const script = [
    say('占い師COします', 0.95), // 1: 話者あり（自動で確定）
    say('霊能COします'), // 2: 話者未定 → 席のタップ
    { segments: [], final: null }, // 3: 聞き取れない
    say('えっと', 0.2), // 4: 聞き取れない（続いたので手入力を案内）
    say('騎士COします', 0.7), // 5: 認識の信頼度が低いので確認待ち
    ...TIMED.map(([, text]) => say(text)),
  ];
  const opened = (await openReal(started.id, { script }))!;
  const { session, players } = opened;
  const id = (i: number) => players[i]!.id;
  const out: Record<string, unknown> = { gameId: started.id };

  await session.press(null);
  session.setSpeaker(id(1));
  out['first'] = await session.release();
  out['afterFirst'] = session.view.value;

  await session.press(null);
  out['unknownRelease'] = (await session.release()) ?? null;
  out['awaiting'] = session.view.value;
  out['assigned'] = await session.assign(id(5));
  out['afterAssign'] = session.view.value;

  await session.press(id(2));
  await session.release();
  out['mishear1'] = session.view.value.notice;
  await session.press(id(2));
  await session.release();
  out['mishear2'] = session.view.value.notice;

  await session.press(id(6));
  await session.release();
  out['lowHeard'] = session.view.value;

  const totals: number[] = [];
  for (const [seat] of TIMED) {
    await session.press(id(seat));
    const t = await session.release();
    if (t) totals.push(t.total);
  }
  out['totals'] = totals;
  out['last'] = session.view.value.lastTimings;
  out['lines'] = session.view.value.lines.length;

  // 自動で確定した CO を取り消す
  const undo = (out['afterFirst'] as { undoable: { factId: string }[] }).undoable[0];
  if (undo) await session.undo(undo.factId);
  out['afterUndo'] = session.view.value.undoable;
  out['changes'] = session.view.value.changes !== undefined;
  out['pendingBefore'] = session.view.value.pending;
  const knight = session.view.value.pending.find((p) => p.label === 'ガク: 騎士CO');
  if (knight) await session.confirm(knight.factId, true);
  out['pendingAfter'] = session.view.value.pending;
  out['summary'] = session.view.value.summary !== undefined;
  opened.close();

  // 再開: ログ・確認待ち・話者未定が戻り、次の発言は前の発言を上書きしない
  const before = await countUtterances(started.id);
  const again = (await openReal(started.id, { script: [say('ハルは人狼だと思う')] }))!;
  out['reopened'] = again.session.view.value;
  await again.session.press(id(1));
  await again.session.release();
  out['afterReopen'] = {
    before,
    after: await countUtterances(started.id),
    lines: again.session.view.value.lines.length,
  };
  again.close();
  return out;
}

const el = document.querySelector('#results')!;
run().then(
  (r) => {
    el.textContent = JSON.stringify(r);
    el.setAttribute('data-done', 'true');
  },
  (e: unknown) => {
    el.textContent = JSON.stringify({ error: e instanceof Error ? `${e.message}\n${e.stack}` : String(e) });
    el.setAttribute('data-done', 'error');
  },
);
