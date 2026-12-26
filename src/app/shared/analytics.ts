/**
 * アクセス解析（ADR-0015）。Google アナリティクス（GA4）へ「どの画面を開いたか」だけを送る。
 * - Google のタグ（gtag.js）は読み込まない。外部のスクリプトは、音声・ログ・推理の結果を読めてしまうため
 * - 音声・発言のログ・推理の結果・ゲームの ID・名前は、引数にも取らない。送る画面は SCREENS にある型だけ
 * - 本番のオリジンのときだけ送る。手元の確認や画面テストから、本物のアナリティクスへは送らない
 */
export const MEASUREMENT_ID = 'G-3JG9B544CF';
export const SITE_ORIGIN = 'https://village-log.withub.jp';
export const ANALYTICS_ORIGIN = 'https://www.google-analytics.com';

const CLIENT_KEY = 'village-log:analytics-client';
const SESSION_KEY = 'village-log:analytics-session';
const OFF_KEY = 'village-log:analytics-off';

/** 画面の型と題名（ui/App.tsx の Route と同じ）。ここにない場所は「そのほか」として送る。 */
export const SCREENS = [
  ['/', 'ホーム'],
  ['/solo/new', 'ソロの準備'],
  ['/solo/:id', 'ソロのプレイ'],
  ['/real/new', 'リアルの準備'],
  ['/real/:id', 'リアルのプレイ'],
  ['/game/:id/board', '盤面'],
  ['/game/:id/log', 'ログ'],
  ['/game/:id/review', '振り返り'],
  ['/archive', '過去ログ'],
  ['/guide', '遊び方'],
  ['/guide/solo', '遊び方（一人で遊ぶ）'],
  ['/guide/real', '遊び方（リアルで使う）'],
  ['/roles', '役職ガイド'],
  ['/settings', '設定'],
  ['/about', 'このサイトについて'],
  ['/terms', 'ご利用について'],
  ['/privacy', 'プライバシーポリシー'],
  ['/external', '外部送信について'],
  ['/contact', 'お問い合わせ'],
] as const;

export interface Screen {
  readonly path: string;
  readonly title: string;
}

/** ハッシュの道を画面の型にする（ゲームの ID を落とす）。 */
export function screenOf(location: string): Screen {
  const parts = (location.split(/[?#]/)[0] ?? '').split('/').filter(Boolean);
  for (const [path, title] of SCREENS) {
    const want = path.split('/').filter(Boolean);
    if (want.length === parts.length && want.every((w, i) => w.startsWith(':') || w === parts[i]))
      return { path, title };
  }
  return { path: '/other', title: 'そのほか' };
}

export interface PageView extends Screen {
  readonly clientId: string;
  readonly sessionId: string;
  /** この端末で初めて。 */
  readonly firstVisit: boolean;
  /** この回（タブ）で初めて。 */
  readonly sessionStart: boolean;
}

/** 送る URL を作る。_et・_ss・_fv がないと、届いても利用者の数に入らない（2026-12-21 に本物で確かめた）。 */
export function buildPageView(v: PageView): string {
  const q = new URLSearchParams({
    v: '2',
    tid: MEASUREMENT_ID,
    cid: v.clientId,
    sid: v.sessionId,
    sct: '1',
    seg: v.sessionStart ? '0' : '1',
    en: 'page_view',
    _et: '1',
    dl: `${SITE_ORIGIN}${v.path}`,
    dt: v.title,
    npa: '1',
  });
  if (v.firstVisit) q.set('_fv', '1');
  if (v.sessionStart) {
    q.set('_nsi', '1');
    q.set('_ss', '1');
  }
  return `${ANALYTICS_ORIGIN}/g/collect?${q.toString()}`;
}

/** 設定で止めているか。 */
export function analyticsStopped(): boolean {
  try {
    return localStorage.getItem(OFF_KEY) === '1';
  } catch {
    return false;
  }
}

/** 端末ごと・回ごとのランダムな番号を消す（「すべてのデータを消す」でも使う）。 */
export function clearAnalyticsIds(): void {
  try {
    localStorage.removeItem(CLIENT_KEY);
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // 保存できない環境では、もともと番号を作らない
  }
}

/** 止める・再開する。止めたときは番号も消す。 */
export function setAnalyticsStopped(stop: boolean): void {
  try {
    if (stop) localStorage.setItem(OFF_KEY, '1');
    else localStorage.removeItem(OFF_KEY);
  } catch {
    // 保存できない環境では、もともと送らない（番号を作れない）
  }
  if (stop) clearAnalyticsIds();
}

/** 端末ごと・回ごとの番号。保存できない環境では undefined（送らない）。 */
function numbers(): Omit<PageView, 'path' | 'title'> | undefined {
  try {
    const client = localStorage.getItem(CLIENT_KEY);
    const session = sessionStorage.getItem(SESSION_KEY);
    const clientId = client ?? crypto.randomUUID();
    const sessionId = session ?? String(Math.floor(Date.now() / 1000));
    if (!client) localStorage.setItem(CLIENT_KEY, clientId);
    if (!session) sessionStorage.setItem(SESSION_KEY, sessionId);
    return { clientId, sessionId, firstVisit: !client, sessionStart: !session };
  } catch {
    return undefined;
  }
}

let lastPath: string | undefined;

/** 画面を開いたことを送る。同じ画面は続けて数えない。失敗してもやり直さず、アプリは動き続ける。 */
export function trackScreen(route: string): void {
  if (location.origin !== SITE_ORIGIN || analyticsStopped()) return;
  const screen = screenOf(route);
  if (screen.path === lastPath) return;
  const n = numbers();
  if (!n) return;
  lastPath = screen.path;
  void fetch(buildPageView({ ...screen, ...n }), {
    method: 'POST',
    mode: 'no-cors',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    keepalive: true,
  }).catch(() => undefined);
}
