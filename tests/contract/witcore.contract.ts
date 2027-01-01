/**
 * witcore の契約テスト（TV-01）。フェイクと本物（TV-05）の両方に同じテストをかける。
 * witcore のリポジトリの CI でも、この関数を本物にかけてもらう（EXT-02・EXT-04）。
 */
import { describe, expect, it } from 'vitest';
import type {
  Candidate,
  Embedder,
  RankFn,
  ScoringConfig,
  SpeechEngine,
  SpeechSegment,
} from '../../src/domain/ports/witcore';

export function describeEmbedderContract(name: string, create: () => Embedder): void {
  describe(`Embedder の契約: ${name}`, () => {
    it('init が次元を返し、embed がその次元のベクトルを返す', async () => {
      const e = create();
      const { dim, modelVersion } = await e.init({ tier: 'standard' });
      expect(dim).toBeGreaterThan(0);
      expect(modelVersion).not.toBe('');
      const [v] = await e.embed(['占い師COします']);
      expect(v).toBeInstanceOf(Float32Array);
      expect(v!.length).toBe(dim);
    });
    it('同じ文は同じベクトル（決定的）', async () => {
      const e = create();
      await e.init({ tier: 'standard' });
      const [a, b] = await e.embed(['Aさんが怪しい', 'Aさんが怪しい']);
      expect([...a!]).toEqual([...b!]);
    });
    it('類似度は対称で、自分自身とは1', async () => {
      const e = create();
      await e.init({ tier: 'light' });
      const [a, b] = await e.embed(['Bさんに投票します', '今日は誰を吊りますか']);
      expect(e.similarity(a!, a!)).toBeCloseTo(1, 5);
      expect(e.similarity(a!, b!)).toBeCloseTo(e.similarity(b!, a!), 6);
      expect(Math.abs(e.similarity(a!, b!))).toBeLessThanOrEqual(1);
    });
    it('意味の近い文の方が、関係のない文より近い', async () => {
      const e = create();
      await e.init({ tier: 'standard' });
      const [q, near, far] = await e.embed(['私が占い師です', '占い師は私です', '昨日の夕飯はカレーだった']);
      expect(e.similarity(q!, near!)).toBeGreaterThan(e.similarity(q!, far!));
    });
    it('空の配列には空の配列を返す', async () => {
      const e = create();
      await e.init({ tier: 'standard' });
      expect(await e.embed([])).toEqual([]);
    });
  });
}

type F = 'situation' | 'similarity' | 'fresh';
const cfg: ScoringConfig<F> = {
  weights: { situation: 0.4, similarity: 0.3, fresh: -0.5 },
  groupBy: 'type',
  perGroup: 1,
  total: 3,
};
const cand = (id: string, group: string, situation: number, similarity: number, fresh = 0): Candidate<F> => ({
  id,
  group,
  features: { situation, similarity, fresh },
});

export function describeRankContract(name: string, rank: RankFn): void {
  describe(`rank の契約: ${name}`, () => {
    const cands = [
      cand('a1', 'organize', 1, 0.2),
      cand('a2', 'organize', 0.5, 0.9),
      cand('b1', 'ask', 0.2, 0.1),
      cand('c1', 'assert', 1, 1, 1),
      cand('c2', 'assert', 0.6, 0.6),
    ];
    it('点数は重み付きの和で、高い順に並ぶ', () => {
      const r = rank(cands, cfg);
      expect(r.map((x) => x.id)).toEqual(['a2', 'c2', 'b1']);
      expect(r[0]!.score).toBeCloseTo(0.47, 9);
      for (let i = 1; i < r.length; i++) expect(r[i - 1]!.score).toBeGreaterThanOrEqual(r[i]!.score);
    });
    it('型ごとの件数と合計の件数を守る', () => {
      expect(rank(cands, { ...cfg, total: 2 })).toHaveLength(2);
      const two = rank(cands, { ...cfg, perGroup: 2, total: 10 });
      expect(two.filter((x) => x.id.startsWith('a'))).toHaveLength(2);
      expect(two).toHaveLength(5);
    });
    it('理由の要素は寄与が正のものを大きい順に', () => {
      const [top] = rank([cand('x', 'g', 1, 0.5, 1)], cfg);
      expect(top!.topFactors).toEqual(['situation', 'similarity']);
    });
    it('同じ入力と seed なら同じ結果。同点は seed で決まる', () => {
      const ties = ['t1', 't2', 't3', 't4', 't5', 't6'].map((id) => cand(id, id, 1, 1));
      const once = rank(ties, { ...cfg, total: 6 }, 42).map((x) => x.id);
      expect(rank(ties, { ...cfg, total: 6 }, 42).map((x) => x.id)).toEqual(once);
      const orders = new Set(
        [1, 2, 3, 4, 5, 6, 7, 8].map((s) =>
          rank(ties, { ...cfg, total: 6 }, s)
            .map((x) => x.id)
            .join(),
        ),
      );
      expect(orders.size).toBeGreaterThan(1);
    });
    it('候補が空なら空', () => {
      expect(rank([], cfg)).toEqual([]);
    });
  });
}

export interface SpeechScript {
  readonly segments: readonly SpeechSegment[];
  readonly final: SpeechSegment | null;
}

/**
 * SpeechEngine の契約。create には「1回目は segments を流して final を返し、2回目は何も聞き取れない」台本を渡す。
 * 本物のエンジンでは、固定の音声を流す仕組みで同じ台本を再現する。
 */
export function describeSpeechContract(
  name: string,
  create: (script: readonly SpeechScript[]) => SpeechEngine,
): void {
  const seg = (text: string, startMs: number): SpeechSegment => ({
    text,
    confidence: 0.9,
    startMs,
    endMs: startMs + 800,
  });
  const script: SpeechScript[] = [
    { segments: [seg('私は', 0), seg('占い師です', 900)], final: seg('私は占い師です', 0) },
    { segments: [], final: null },
  ];
  describe(`SpeechEngine の契約: ${name}`, () => {
    it('init が方式とモデルの版を返す', async () => {
      const e = create(script);
      const r = await e.init({ lang: 'ja-JP', hints: ['アリス', '占い師'] });
      expect(['native-local', 'whisper', 'reazonspeech', 'chibi-asr-v2']).toContain(r.mode);
      expect(r.modelVersion).not.toBe('');
      e.dispose();
    });
    it('押している間に切れ目が順に届き、離すと確定する', async () => {
      const e = create(script);
      await e.init({ lang: 'ja-JP' });
      const got: SpeechSegment[] = [];
      e.start((s) => got.push(s));
      const final = await e.stop();
      expect(got.map((s) => s.text)).toEqual(['私は', '占い師です']);
      expect(final?.text).toBe('私は占い師です');
      for (const s of [...got, final!]) {
        expect(s.confidence).toBeGreaterThanOrEqual(0);
        expect(s.confidence).toBeLessThanOrEqual(1);
        expect(s.endMs).toBeGreaterThanOrEqual(s.startMs);
      }
      e.dispose();
    });
    it('聞き取れなければ null。続けて押せる', async () => {
      const e = create(script);
      await e.init({ lang: 'ja-JP', lowMemory: true });
      e.start(() => undefined);
      await e.stop();
      e.start(() => undefined);
      expect(await e.stop()).toBeNull();
      e.dispose();
    });
    it('押さずに離しても null', async () => {
      const e = create(script);
      await e.init({ lang: 'ja-JP' });
      expect(await e.stop()).toBeNull();
      e.dispose();
    });
  });
}
