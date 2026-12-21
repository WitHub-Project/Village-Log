import type { ClassifierContent, UtteranceCategory } from '../content';
import type { Embedder, EmbedderInitResult } from '../ports/witcore';
import { canonical, type Dictionary } from './normalize';

/**
 * 発言の分類器（設計 7.1-3、仕様 5.2・5.7。NLU-04）。
 * (1) 規則ベース: キーワードの型。埋め込みなしで動く（モデルの読み込み中・メモリの少ない端末）
 * (2) 埋め込み＋線形層: 重みは classifier.v1.json。埋め込みのモデルの版と次元が合うときだけ使う
 * どちらも確信度0.5未満は「雑談・その他」にする。
 */

export const MIN_CLASSIFY_CONFIDENCE = 0.5;
/** 確信度が足りないときの分類。 */
export const FALLBACK_CATEGORY: UtteranceCategory = 'chat';

export interface Classification {
  readonly category: UtteranceCategory;
  readonly confidence: number;
  /** 確信度が足りず「その他」にした。 */
  readonly fallback: boolean;
  /** 「その他」にする前の、いちばん近かった分類。 */
  readonly best: UtteranceCategory;
}

export interface Classifier {
  readonly mode: 'rules' | 'embedding';
  classify(texts: readonly string[]): Promise<Classification[]>;
}

function decide(best: UtteranceCategory, confidence: number): Classification {
  const ok = confidence >= MIN_CLASSIFY_CONFIDENCE;
  return { category: ok ? best : FALLBACK_CATEGORY, confidence, fallback: !ok, best };
}

// ---- (1) 規則ベース ----

/** 分類ごとの手がかり（正規化した後の形。カタカナはひらがなになる）。並び順は同点のときの優先順。 */
const RULES: readonly (readonly [UtteranceCategory, RegExp])[] = [
  ['coWithdraw', /co.{0,4}(?:撤回|取り下げ|とりさげ|取り消)/],
  ['nonCo', /非co|役職(?:は)?(?:なし|無し|ない|ありません)|村人です|素村/],
  ['co', /co(?:します|です|する)?$|(?:占い師|霊能者|騎士|狩人)です/],
  ['divineReport', /占(?:って|った|い結果|いの結果).{0,12}(?:白|黒)/],
  ['mediumReport', /霊能(?:の)?結果|(?:処刑|吊られ)た.{0,8}(?:白|黒|人間|人狼)でした/],
  ['guardReport', /(?:守|護衛)(?:りました|った|っていました|しました|成功)/],
  ['voteDeclare', /(?:投票|入れ)(?:します|ます|る)|投票先は/],
  ['requestTarget', /占って(?:ほしい|もらえ|ください)|占い先|護衛先(?:は|を)?(?:決め|お任せ)|守ってあげ/],
  [
    'object',
    /違います|ちがいます|違う|ちがう|反対|そんなことない|おかしい|納得でき|疑われ.{0,6}(?:心外|困|違)|わたしは村/,
  ],
  ['suspect', /怪し|あやし|疑(?:って|い|わしい)|黒い|人狼っぽ|狼っぽ|吊りたい|処刑したい|嘘っぽ|うそっぽ/],
  ['defend', /白い|信じ|人間だと思|村っぽ|庇|かば|大丈夫だと|疑うのは早/],
  ['agree', /同意|賛成|同じ意見|確かに|たしかに|その通り|そのとおり|わかります|分かります|それな/],
  [
    'question',
    /\?$|ですか$|ますか$|でしょうか|どう(?:思|して|です)|なぜ|なんで|誰が|誰を|誰に|どっち|どちら|教えて/,
  ],
  ['answer', /^(?:はい|いいえ|うん|ええ|それは|理由は|だって|えっと、?理由)/],
  ['proposeProgress', /グレラン|指定|ローラー|進行|順番に|決めましょう|しませんか|しましょう/],
  ['summarize', /整理|まとめ|現状|状況を確認|ここまでを/],
  ['truthAnalysis', /真贋|本物|偽物|真目|偽目|騙り|かたり|真(?:の|だと)|偽(?:の|だと)/],
  ['lineAnalysis', /ライン|繋が|つなが|仲間同士|かばい合|庇い合|票が揃|票がそろ/],
  ['breakdownAnalysis', /内訳|吊り数|残り.{0,4}(?:人|手)|あと何人|狼が何人|人狼が何人|計算/],
  ['changeOpinion', /やっぱり|考え直|意見を変え|見直し|撤回します/],
  ['hold', /わからない|分からない|わかりません|分かりません|保留|迷って|まだ決め|様子を見/],
  ['chat', /よろしく|おはよう|ありがとう|おつかれ|お疲れ|こんにちは|がんばろう|頑張/],
];

/** 規則ベースの確信度（当たった型の数で上がる。1つで0.6）。 */
const ruleConfidence = (hits: number): number => (hits === 0 ? 0.2 : Math.min(0.9, 0.45 + 0.15 * hits));

export function classifyByRules(text: string, dictionary?: Dictionary): Classification {
  const t = canonical(text, dictionary);
  let best: UtteranceCategory = FALLBACK_CATEGORY;
  let bestHits = 0;
  for (const [category, re] of RULES) {
    const hits = [...t.matchAll(new RegExp(re.source, 'g'))].length;
    if (hits > bestHits) {
      best = category;
      bestHits = hits;
    }
  }
  return decide(best, ruleConfidence(bestHits));
}

export function ruleClassifier(dictionary?: Dictionary): Classifier {
  return {
    mode: 'rules',
    classify: (texts) => Promise.resolve(texts.map((t) => classifyByRules(t, dictionary))),
  };
}

// ---- (2) 埋め込み＋線形層 ----

/** 線形層とソフトマックス。 */
export function classifyVector(vector: Float32Array, model: ClassifierContent): Classification {
  const { dim, labels, weights, bias } = model;
  if (vector.length !== dim) throw new Error(`埋め込みの次元が合いません: ${vector.length} ≠ ${dim}`);
  const logits = labels.map((_, k) => {
    let z = bias[k] ?? 0;
    for (let i = 0; i < dim; i++) z += (weights[k * dim + i] ?? 0) * vector[i]!;
    return z;
  });
  const max = Math.max(...logits);
  const exps = logits.map((z) => Math.exp(z - max));
  const sum = exps.reduce((a, b) => a + b, 0);
  let top = 0;
  for (let k = 1; k < labels.length; k++) if (exps[k]! > exps[top]!) top = k;
  return decide(labels[top]!, exps[top]! / sum);
}

/** 線形層の形が正しいか。 */
export function isValidModel(model: ClassifierContent): boolean {
  return (
    model.labels.length > 0 &&
    model.weights.length === model.labels.length * model.dim &&
    model.bias.length === model.labels.length
  );
}

export function embeddingClassifier(
  embedder: Embedder,
  model: ClassifierContent,
  dictionary?: Dictionary,
): Classifier {
  return {
    mode: 'embedding',
    async classify(texts) {
      const vectors = await embedder.embed(texts.map((t) => canonical(t, dictionary)));
      return vectors.map((v) => classifyVector(v, model));
    },
  };
}

export interface ClassifierChoice {
  readonly embedder?: Embedder;
  /** 埋め込みの初期化の結果（まだなら規則ベース）。 */
  readonly embedderInfo?: EmbedderInitResult;
  readonly model?: ClassifierContent;
  readonly dictionary?: Dictionary;
}

/** 使える分類器を選ぶ。埋め込みが用意でき、モデルの版と次元が重みと合うときだけ埋め込みを使う。 */
export function chooseClassifier(choice: ClassifierChoice): Classifier {
  const { embedder, embedderInfo, model, dictionary } = choice;
  if (
    embedder &&
    embedderInfo &&
    model &&
    isValidModel(model) &&
    embedderInfo.dim === model.dim &&
    embedderInfo.modelVersion === model.embedderModel
  )
    return embeddingClassifier(embedder, model, dictionary);
  return ruleClassifier(dictionary);
}
