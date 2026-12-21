import { openSpeech } from '@app/real/speech';
import type { PlayerId } from '@domain/types';

/** speech Worker の確認（REAL-02。tests/e2e/speech-worker.spec.ts が読む）。台本のエンジンで動かす。 */
const seg = (text: string, startMs: number, endMs: number, confidence = 0.9) => ({
  text,
  startMs,
  endMs,
  confidence,
});

async function run() {
  const results: Record<string, unknown> = {};
  const speech = openSpeech({
    players: [
      { id: 'p1' as PlayerId, name: 'アリス', reading: 'ありす' },
      { id: 'p2' as PlayerId, name: 'タク', reading: 'たく' },
    ],
    deviceMemory: 2,
    script: [
      { segments: [seg('占い師', 0, 400), seg('COします', 400, 900)], final: seg('占い師COします', 0, 900) },
      { segments: [], final: null },
    ],
  });
  results['loadingFirst'] = speech.state.value.kind;
  await speech.start();
  results['ready'] = speech.state.value;
  const first = await speech.stop();
  results['first'] = first;
  await speech.start();
  results['second'] = await speech.stop();
  speech.close();
  results['closed'] = speech.state.value.kind;
  try {
    await speech.start();
    results['afterClose'] = 'started';
  } catch (e) {
    results['afterClose'] = e instanceof Error ? e.message : String(e);
  }
  return results;
}

const out = document.querySelector('#results')!;
run().then(
  (r) => {
    out.textContent = JSON.stringify(r);
    out.setAttribute('data-done', 'true');
  },
  (e: unknown) => {
    out.textContent = JSON.stringify({ error: e instanceof Error ? e.message : String(e) });
    out.setAttribute('data-done', 'error');
  },
);
