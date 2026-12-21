import { useEffect, useRef, useState } from 'preact/hooks';
import { Link, useLocation } from 'wouter-preact';
import s from './header.module.css';

/** ヘッダーの高さ（global.css の --header-height と同じ）。これより上にいる間は隠さない。 */
export const HEADER_HEIGHT = 56;
/** 指の小さな揺れでは出し入れしない（px）。 */
const JITTER_PX = 6;

/**
 * 下へ読み進めると隠れ、上へ戻すと現れる（UX-09）。ページの先頭近くでは常に出す。
 * 画面が変わったときと、キーボードでヘッダーに移ったときも出す。
 */
export function useHideOnScroll(): readonly [boolean, () => void] {
  const [hidden, setHidden] = useState(false);
  const last = useRef(0);
  useEffect(() => {
    last.current = window.scrollY;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const y = window.scrollY;
        const dy = y - last.current;
        if (y <= HEADER_HEIGHT) setHidden(false);
        else if (dy > JITTER_PX) setHidden(true);
        else if (dy < -JITTER_PX) setHidden(false);
        else return;
        last.current = y;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return [hidden, () => setHidden(false)];
}

/** 画面の上のヘッダー（UX-09）。ロゴを押すとホームへ。 */
export function AppHeader() {
  const [hidden, show] = useHideOnScroll();
  const [location] = useLocation();
  useEffect(show, [location]);
  return (
    <header class={hidden ? `${s['header']} ${s['hidden']}` : s['header']} onFocusIn={show}>
      <div class={s['inner']}>
        <Link href="/" class={s['home']} aria-label="Village Log（ホーム）">
          <img class={s['logo']} src="/brand/logo-header.webp" alt="" width={212} height={40} />
        </Link>
      </div>
    </header>
  );
}
