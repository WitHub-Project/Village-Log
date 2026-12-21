import { useEffect } from 'preact/hooks';

/** 左右のスワイプ（横に80px以上、縦の動きより大きいとき）。入力欄の上では反応しない。 */
export const SWIPE_PX = 80;

export function useSwipe(onLeft?: () => void, onRight?: () => void): void {
  useEffect(() => {
    let start: { x: number; y: number } | undefined;
    const down = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      start = t?.closest('input, textarea, select, [role="dialog"]')
        ? undefined
        : { x: e.clientX, y: e.clientY };
    };
    const up = (e: PointerEvent) => {
      if (!start) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      start = undefined;
      if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      if (dx < 0) onLeft?.();
      else onRight?.();
    };
    document.addEventListener('pointerdown', down);
    document.addEventListener('pointerup', up);
    return () => {
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('pointerup', up);
    };
  }, [onLeft, onRight]);
}
