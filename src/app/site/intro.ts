/**
 * ホームの「Village Log とは」（UX-24。ADR 0036）。画面と、ビルドで作る本文入りの HTML の両方に出す。
 * 書いてあることは、アプリの実際の動きと合わせる。
 */
export const INTRO = {
  heading: 'Village Log とは',
  lead: 'Village Log は、人狼ゲームを一人でも集まっても楽しめる、無料のブラウザアプリです。会員登録やインストールはいりません。',
  points: [
    'CPU を相手に、5〜12人の村で練習と対戦ができます。難易度は初級・中級・上級の3つです。',
    '対面で遊ぶ人狼では、15人までの村の発言と投票を記録し、推理を手伝います。',
    '出てくる役職は、村人・占い師・霊能者・騎士・人狼・狂人の6つです。',
  ],
  links: [
    { label: '人狼のルール', href: '/guide' },
    { label: 'CPU と遊ぶ流れ', href: '/guide/solo' },
    { label: '集まって遊ぶときの使い方', href: '/guide/real' },
    { label: '役職と人数ごとの配役', href: '/roles' },
    { label: 'よくある質問', href: '/about' },
  ],
} as const;

/** ホームの絵に重ねる言葉。 */
export const CATCH = ['今夜も、', '村に人狼がいる'] as const;
