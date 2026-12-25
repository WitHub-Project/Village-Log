import { useEffect, useRef, useState } from 'preact/hooks';
import { castMembers, openVoiceTest, type CastMember, type VoiceTest } from '@app/shared/voice-test';
import { Button } from '../components';
import s from './screens.module.css';

/** 設定の「CPU の声を試す」（UX-25）。押すまでモデルは取らない。 */
export function CastVoices() {
  const [members, setMembers] = useState<readonly CastMember[]>([]);
  const [status, setStatus] = useState('');
  const test = useRef<VoiceTest | undefined>(undefined);
  useEffect(() => {
    void castMembers().then(setMembers, () => undefined);
    return () => test.current?.close();
  }, []);
  const play = (m: CastMember) => {
    test.current ??= openVoiceTest(setStatus);
    test.current.play(m);
  };
  return (
    <>
      <p class={s['help']}>
        CPU の声を試す（ソロの読み上げの声。はじめに約10MBを端末に保存します。声は端末の中で作ります）
      </p>
      <div class={s['voices']} role="group" aria-label="CPU の声を試す">
        {members.map((m) => (
          <Button key={m.id} variant="ghost" onClick={() => play(m)}>
            {m.name}
          </Button>
        ))}
      </div>
      <p class={s['help']} role="status">
        {status}
      </p>
    </>
  );
}
