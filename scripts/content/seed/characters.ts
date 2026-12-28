/** キャラクター名簿の初期表（CNT-06。content-src/characters.xlsx の種。以後は xlsx を正にする）。副題は合成画像のまま。 */
export const CHARACTER_SHEET = '名簿';
export const CHARACTER_HEADER = ['id', '表示名', 'ローマ字', '性別', '性格', '副題'] as const;

// ユウマ・アリスの画像の表記は「おしゃれ」だが、性格はおしゃべり（GAP-02）
export const CHARACTER_ROWS: readonly (readonly string[])[] = [
  ['taku', 'ヤマト', 'Yamato', '男性', '穏やか', 'Gentle'], // id は肖像の名前のまま（旧名タク。UX-32）
  ['ren', 'レン', 'Ren', '男性', '強気', 'Aggressive'],
  ['gaku', 'ガク', 'Gaku', '男性', '強気', 'Bold'],
  ['sou', 'ソウ', 'Sou', '男性', '慎重', 'Cautious'],
  ['kei', 'ケイ', 'Kei', '男性', '慎重', 'Prudent'],
  ['yuma', 'ユウマ', 'Yuma', '男性', 'おしゃべり', 'Stylish'],
  ['haru', 'ハル', 'Haru', '女性', '穏やか', 'Gentle'],
  ['hina', 'ヒナ', 'Hina', '女性', '穏やか', 'Mild'],
  ['rui', 'ルイ', 'Rui', '女性', '強気', 'Aggressive'],
  ['mio', 'ミオ', 'Mio', '女性', '慎重', 'Cautious'],
  ['chika', 'サヤ', 'Saya', '女性', '慎重', 'Prudent'], // id は肖像の名前のまま（旧名チカ。UX-08）
  ['alice', 'アリス', 'Alice', '女性', 'おしゃべり', 'Stylish'],
];
