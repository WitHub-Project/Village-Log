import { describe, expect, it, vi } from 'vitest';
import { MicError, micErrorText, openAgain, within, type Mic } from './mic';

const mic = { alive: true } as Mic;
const broken = () => new MicError(new DOMException('Failed to start the audio device', 'InvalidStateError'));

describe('マイクを開く（UX-34）', () => {
  it('開けなければ、1回だけ開き直す', async () => {
    const open = vi.fn<() => Promise<Mic>>().mockRejectedValueOnce(broken()).mockResolvedValue(mic);
    expect(await openAgain(open, 0)).toBe(mic);
    expect(open).toHaveBeenCalledTimes(2);

    const never = vi.fn<() => Promise<Mic>>().mockRejectedValue(broken());
    await expect(openAgain(never, 0)).rejects.toThrow('InvalidStateError: Failed to start the audio device');
    expect(never).toHaveBeenCalledTimes(2);
  });
  it('許可がないときは、開き直さない', async () => {
    const open = vi
      .fn<() => Promise<Mic>>()
      .mockRejectedValue(new MicError(new DOMException('', 'NotAllowedError')));
    await expect(openAgain(open, 0)).rejects.toThrow('許可されていません');
    expect(open).toHaveBeenCalledTimes(1);
  });
  it('許可してあるのに iPhone のマイクが止まっているときは、終了して開き直すよう案内する', () => {
    const e = new DOMException('No AVAudioSessionCaptureDevice', 'NotAllowedError');
    expect(micErrorText(e)).toContain('完全に終了して');
  });
  it('音の入口から返事がなければ、上限で失敗にする', async () => {
    await expect(within(new Promise(() => undefined), 10)).rejects.toThrow('音の入口が動きません');
    await expect(within(Promise.resolve(1), 10)).resolves.toBe(1);
    // 重ねて待たせない
    const open = vi.fn<() => Promise<Mic>>(() =>
      within(new Promise<Mic>(() => undefined), 10).catch((e: unknown) => Promise.reject(new MicError(e))),
    );
    await expect(openAgain(open, 0)).rejects.toThrow('音の入口が動きません');
    expect(open).toHaveBeenCalledTimes(1);
  });
});
