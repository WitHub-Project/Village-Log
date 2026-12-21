import { useEffect } from 'preact/hooks';

/**
 * 左右のスワイプ（横に80px以上、縦の動きより大きいとき）。入力欄の上では反応しない。
 * タッチではブラウザが横のスクロールを始めると pointercancel になるので、最後に動いた位置で判定する。
 */
export const SWIPE_PX = 80;

export function useSwipe(onLeft?: () => void, onRight?: () => void): void {
  useEffect(() => {
    let start: { x: number; y: number } | undefined;
    let last: { x: number; y: number } | undefined;
    const down = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      start = t?.closest('input, textarea, select, [role="dialog"], [data-no-swipe]')
        ? undefined
        : { x: e.clientX, y: e.clientY };
      last = start;
    };
    const move = (e: PointerEvent) => {
      if (start) last = { x: e.clientX, y: e.clientY };
    };
    const end = (at: { x: number; y: number } | undefined) => {
      if (!start || !at) return;
      const dx = at.x - start.x;
      const dy = at.y - start.y;
      start = undefined;
      if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      if (dx < 0) onLeft?.();
      else onRight?.();
    };
    const up = (e: PointerEvent) => end({ x: e.clientX, y: e.clientY });
    const cancel = () => end(last);
    document.addEventListener('pointerdown', down);
    document.addEventListener('pointermove', move, { passive: true });
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', cancel);
    return () => {
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', cancel);
    };
  }, [onLeft, onRight]);
}
