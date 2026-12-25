import { effect } from '@preact/signals';
import { CHARACTER_VOICES } from '@domain/voice/cast';
import { appContent, contentOf } from '../content/store';
import { castReader } from './line-reader';

/** 設定で CPU の声を試す（UX-25）。 */
export interface CastMember {
  readonly id: string;
  readonly name: string;
}

export async function castMembers(): Promise<readonly CastMember[]> {
  return contentOf(await appContent(), 'characters').characters.map(({ id, name }) => ({ id, name }));
}

export interface VoiceTest {
  /** 押した操作の中で呼ぶ。 */
  play(m: CastMember): void;
  close(): void;
}

const NOTE = {
  preparing: '声を用意しています…',
  ready: '',
  muted: '音を出せませんでした。もう一度押してください。',
  device: '声を用意できませんでした。通信を確かめて、設定を開き直してください。',
} as const;

export function openVoiceTest(onStatus: (text: string) => void): VoiceTest {
  // 端末の声で代わりに読むと、どの声か分からなくなるので読まない
  const silent = {
    say: () => undefined,
    speaking: () => false,
    stop: () => undefined,
    close: () => undefined,
  };
  const reader = castReader({ voices: CHARACTER_VOICES, fallback: silent });
  const off = effect(() => onStatus(NOTE[reader.state.value.kind]));
  return {
    play(m) {
      reader.stop();
      reader.unlock(); // 音の出口が止まっていれば作り直す
      reader.say(m.id, `${m.name}です。夜が明けました。昨日の夜の話から始めましょう。`);
    },
    close() {
      off();
      reader.close();
    },
  };
}
