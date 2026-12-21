import { describe, expect, it } from 'vitest';
import type { ClassifierContent, UtteranceCategory } from '../content';
import { FAKE_EMBEDDING_DIM, FakeEmbedder } from '../ports/fakes';
import {
  chooseClassifier,
  classifyByRules,
  classifyVector,
  FALLBACK_CATEGORY,
  isValidModel,
  MIN_CLASSIFY_CONFIDENCE,
} from './classify';
import { canonical } from './normalize';

describe('規則ベース', () => {
  it.each<[string, UtteranceCategory]>([
    ['さっきのCOは撤回します', 'coWithdraw'],
    ['非COです', 'nonCo'],
    ['占い師です', 'co'],
    ['アリスさんを占って白でした', 'divineReport'],
    ['霊能結果を言います', 'mediumReport'],
    ['昨夜はボブさんを守りました', 'guardReport'],
    ['アリスさんに投票します', 'voteDeclare'],
    ['ボブさんが怪しいです', 'suspect'],
    ['ボブさんは信じていいと思う', 'defend'],
    ['確かに、同じ意見です', 'agree'],
    ['それは違います、わたしは村です', 'object'],
    ['どう思いますか？', 'question'],
    ['はい、理由は投票先が変わったからです', 'answer'],
    ['今日はグレランにしませんか', 'proposeProgress'],
    ['一度整理すると、まとめはこうです', 'summarize'],
    ['リンさんを占ってほしいです', 'requestTarget'],
    ['どちらが本物か、偽物は誰か考えたい', 'truthAnalysis'],
    ['あの二人はラインが繋がっている', 'lineAnalysis'],
    ['内訳を考えると吊り数は残り2回', 'breakdownAnalysis'],
    ['やっぱり考え直しました', 'changeOpinion'],
    ['まだ分からないので保留で', 'hold'],
    ['よろしくお願いします', 'chat'],
  ])('%s → %s', (text, category) => {
    const c = classifyByRules(text);
    expect(c.category).toBe(category);
    expect(c.confidence).toBeGreaterThanOrEqual(MIN_CLASSIFY_CONFIDENCE);
  });
  it('手がかりがなければ確信度0.5未満で「その他」', () => {
    expect(classifyByRules('ふむふむ')).toEqual({
      category: FALLBACK_CATEGORY,
      confidence: 0.2,
      fallback: true,
      best: 'chat',
    });
  });
  it('当たった型が多いほど確信度が上がる（上限0.9）', () => {
    expect(classifyByRules('怪しい').confidence).toBeCloseTo(0.6);
    expect(classifyByRules('怪しい、怪しい、疑っている、怪しい').confidence).toBe(0.9);
  });
});

/** フェイクの埋め込みで、分類ごとの例文の重心を重みにした線形層を作る。 */
async function fakeModel(
  examples: Record<string, readonly string[]>,
  scale = 30,
): Promise<ClassifierContent> {
  const embedder = new FakeEmbedder();
  const labels = Object.keys(examples) as UtteranceCategory[];
  const weights: number[] = [];
  for (const label of labels) {
    const vs = await embedder.embed(examples[label]!.map((t) => canonical(t)));
    const centroid = new Float32Array(FAKE_EMBEDDING_DIM);
    for (const v of vs) for (let i = 0; i < v.length; i++) centroid[i] = centroid[i]! + v[i]! / vs.length;
    weights.push(...Array.from(centroid, (x) => x * scale));
  }
  return {
    kind: 'classifier',
    schemaVersion: 1,
    contentVersion: '0.0.0-test',
    draft: true,
    embedderModel: 'fake-ngram-1',
    dim: FAKE_EMBEDDING_DIM,
    labels,
    weights,
    bias: labels.map(() => 0),
  };
}

describe('埋め込み＋線形層（フェイクの埋め込み）', () => {
  const examples = {
    suspect: ['アリスさんが怪しい', 'ボブさんは怪しいと思う', 'リンさんの発言が怪しい'],
    agree: ['わたしも同じ意見です', 'その意見に賛成です', '同じ意見ですね'],
    chat: ['よろしくお願いします', 'おはようございます', 'お疲れさまでした'],
  };
  const info = { modelVersion: 'fake-ngram-1', dim: FAKE_EMBEDDING_DIM };

  it('近い例文の分類になる', async () => {
    const model = await fakeModel(examples);
    expect(isValidModel(model)).toBe(true);
    const c = chooseClassifier({ embedder: new FakeEmbedder(), embedderInfo: info, model });
    expect(c.mode).toBe('embedding');
    const [a, b, d] = await c.classify(['ユウマさんが怪しい', '同じ意見に賛成', 'よろしくお願いしますね']);
    expect([a!.category, b!.category, d!.category]).toEqual(['suspect', 'agree', 'chat']);
    expect(a!.confidence).toBeGreaterThanOrEqual(MIN_CLASSIFY_CONFIDENCE);
  });
  it('確信度が0.5未満なら「その他」', async () => {
    const flat = await fakeModel(examples, 0.01);
    const [c] = await chooseClassifier({
      embedder: new FakeEmbedder(),
      embedderInfo: info,
      model: flat,
    }).classify(['怪しい']);
    expect(c).toMatchObject({ category: FALLBACK_CATEGORY, fallback: true });
    expect(c!.confidence).toBeLessThan(MIN_CLASSIFY_CONFIDENCE);
  });
  it('ソフトマックスの確率', () => {
    const model: ClassifierContent = {
      ...({} as ClassifierContent),
      dim: 2,
      labels: ['suspect', 'defend'],
      weights: [1, 0, 0, 1],
      bias: [0, 0],
    };
    const c = classifyVector(new Float32Array([2, 0]), model);
    expect(c.best).toBe('suspect');
    expect(c.confidence).toBeCloseTo(Math.exp(2) / (Math.exp(2) + 1));
    expect(() => classifyVector(new Float32Array(3), model)).toThrow('次元');
  });
});

describe('分類器の選択', () => {
  const info = { modelVersion: 'fake-ngram-1', dim: FAKE_EMBEDDING_DIM };
  it('埋め込みがない・未初期化・版や次元が違う・重みが壊れている → 規則ベース', async () => {
    const model = await fakeModel({ chat: ['よろしく'], suspect: ['怪しい'] });
    const embedder = new FakeEmbedder();
    expect(chooseClassifier({ model }).mode).toBe('rules');
    expect(chooseClassifier({ embedder, model }).mode).toBe('rules');
    expect(chooseClassifier({ embedder, embedderInfo: { ...info, modelVersion: 'other' }, model }).mode).toBe(
      'rules',
    );
    expect(
      chooseClassifier({ embedder, embedderInfo: { ...info, dim: FAKE_EMBEDDING_DIM * 2 }, model }).mode,
    ).toBe('rules');
    expect(chooseClassifier({ embedder, embedderInfo: info, model: { ...model, bias: [] } }).mode).toBe(
      'rules',
    );
    expect(chooseClassifier({ embedder, embedderInfo: info, model }).mode).toBe('embedding');
  });
  it('規則ベースの分類器も同じ形で返す', async () => {
    const [c] = await chooseClassifier({}).classify(['ボブさんが怪しい']);
    expect(c!.category).toBe('suspect');
  });
});
