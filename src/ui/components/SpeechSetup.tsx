import type { SpeechState } from '@app/real/speech';
import { Button } from './index';
import s from './components.module.css';

const mb = (bytes: number) => `約${Math.round(bytes / 1e6)}MB`;

/**
 * 音声入力の準備（REAL-11）。モデルが大きいので、押すまで取らない。大きさと進み具合を出し、
 * 待っている間も手入力で続けられる。準備が済んだら（または使えないときは）何も出さない。
 */
export function SpeechSetup({
  state,
  onPrepare,
}: {
  readonly state: SpeechState;
  readonly onPrepare: () => void;
}) {
  if (state.kind === 'setup')
    return (
      <div class={s['speechSetup']} role="group" aria-label="音声入力の準備">
        {state.error && <p role="alert">{state.error}</p>}
        <p>
          {state.downloadBytes > 0
            ? `初めに音声認識のモデル（${mb(state.downloadBytes)}）を端末に保存します。Wi-Fi をおすすめします。`
            : '音声認識のモデルは端末にあります。'}
          音声は端末の中だけで文字にし、保存も送信もしません。
        </p>
        {state.lowMemory && (
          <p>メモリの少ない端末では、動かないことや、画面が読み込み直されることがあります。</p>
        )}
        <Button onClick={onPrepare}>
          {state.downloadBytes > 0 ? 'モデルを保存して音声入力を始める' : '音声入力を始める'}
        </Button>
      </div>
    );
  if (state.kind === 'downloading') {
    const percent = Math.floor((state.loaded / state.total) * 100);
    return (
      <div class={s['speechSetup']}>
        <label>
          モデルを保存しています（{mb(state.total)}のうち{percent}%）
          <progress max={100} value={percent} />
        </label>
      </div>
    );
  }
  if (state.kind === 'preparing')
    return (
      <p class={s['speechSetup']} role="status">
        音声入力を準備しています…
      </p>
    );
  return null;
}
