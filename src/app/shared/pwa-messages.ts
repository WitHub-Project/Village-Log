/**
 * 画面と Service Worker のやりとり（UX-33。ADR 0043）。
 */
/** Service Worker → 画面: 更新の切り替えを自分でする版か（前の版の画面は答えない）。 */
export const ASK_UPDATES = 'village-log:handles-updates';
/** 画面 → 待っている Service Worker: いま切り替えてよい。 */
export const SWITCH_NOW = 'village-log:switch-now';
/** Service Worker が前の版の画面を開き直すときに、アドレスに付ける印（新しい版の画面が消す）。 */
export const UPDATED_PARAM = 'updated';
