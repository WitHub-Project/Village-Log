import type { ContentKind, ContentOf } from '@domain/content';

/** 配信データの最小の正しい例（テスト用。CNT-01）。 */
export function sampleContent(): { [K in ContentKind]: ContentOf<K> } {
  const head = <K extends ContentKind>(kind: K) => ({ kind, schemaVersion: 1 as const, contentVersion: '1.0.0', draft: true });
  return {
    advices: {
      ...head('advices'),
      situations: [{ id: 'C01', tag: '序盤の方針', scenes: ['初日でまだ誰もCOしていない', '議論が始まったばかり'] }],
      advices: [
        {
          id: 'A-0001',
          role: 'all',
          type: 'organize',
          stage: 'firstDay',
          level: 'beginner',
          situationId: 'C01',
          text: '{占い師A}さんの結果を先に聞きましょう',
          plainText: '占い師の結果を先に聞きましょう',
          slots: ['占い師A'],
          conditions: { requireSelfRole: 'seer', hideIfUnfilled: true },
          version: 'v1',
        },
      ],
    },
    cpuLines: {
      ...head('cpuLines'),
      sets: [
        {
          id: 'L-001',
          category: 'morningReaction',
          situationTag: '初日の始まり',
          roles: {},
          lines: [
            { id: 'L-001-A', personality: 'calm', gender: 'any', text: 'よろしくお願いします', slots: [], version: 'v1' },
            { id: 'L-001-B-M', personality: 'bold', gender: 'male', text: '{対象}、話を聞かせろ', slots: ['target'], version: 'v2' },
          ],
        },
      ],
    },
    personalities: {
      ...head('personalities'),
      personalities: (['calm', 'bold', 'careful', 'chatty'] as const).map((id, i) => ({
        id,
        label: ['穏やか', '強気', '慎重', 'おしゃべり'][i]!,
        description: '説明',
        firstPerson: { male: 'わたし', female: 'わたし' },
        callStyle: id === 'bold' ? ('plain' as const) : ('san' as const),
        speakProbability: [0.5, 0.6, 0.4, 0.8][i]!,
        suspicionThreshold: [0.4, 0.25, 0.4, 0.3][i]!,
        minEvidence: id === 'careful' ? 2 : 0,
        opinionFlexibility: 0.5,
        fakeSeerRateAsWolf: [0.2, 0.6, 0.3, 0.4][i]!,
        fakeRateAsMadman: [0.5, 0.8, 0.5, 0.7][i]!,
        voice: { pitch: 1, rate: 1 },
        color: '#33aa66',
      })),
    },
    characters: {
      ...head('characters'),
      characters: [
        {
          id: 'yuma',
          name: 'ユウマ',
          romaji: 'Yuma',
          gender: 'male',
          personality: 'chatty',
          subtitle: 'Cheerful',
          portrait: { small: 'characters/yuma-256.webp', large: 'characters/yuma-512.webp' },
          color: '#ff9933',
        },
      ],
    },
    regulations: {
      ...head('regulations'),
      defaultId: 'nine',
      presets: [
        {
          id: 'nine',
          name: '9人村',
          roles: { villager: 3, seer: 1, medium: 1, knight: 1, werewolf: 2, madman: 1 },
          firstNightSeer: 'random-white',
          firstNightAttack: false,
          consecutiveGuard: false,
          villagersNeverLie: true,
          runoffTie: 'none',
          solo: true,
          draft: false,
        },
      ],
    },
    rules: {
      ...head('rules'),
      contradictions: Object.fromEntries(
        (['C-01', 'C-02', 'C-03', 'C-04', 'C-05', 'C-06', 'C-07', 'C-08', 'C-09', 'C-10'] as const).map((id) => [
          id,
          { severity: 'caution' as const, enabled: true, disabledFor: [] as string[], message: `${id} の表示文` },
        ]),
      ) as unknown as ContentOf<'rules'>['contradictions'],
      features: Object.fromEntries(
        (
          [
            'defendedBlack',
            'lateVoteChange',
            'quiet',
            'unexplainedFlip',
            'followerOnly',
            'votedWithBlack',
            'earlySuspectedBlack',
            'lineWithBlack',
          ] as const
        ).map((id) => [id, { multiplier: 1.2, reason: `${id} の根拠` }]),
      ) as unknown as ContentOf<'rules'>['features'],
      lineWeights: { defend: 1, agree: 0.5, sameVote: 0.5, suspect: -1 },
      thresholds: { autoConfirm: 0.9, classify: 0.5 },
      displayStep: 0.05,
      hiddenRoleWeights: { seer: 0.05, medium: 0.5, knight: 1 },
      adviceWeights: { situation: 0.4, similarity: 0.3, pendingAction: 0.2, contradiction: 0.1, recentlyShown: -0.5 },
      recentWindowMs: 300000,
    },
    dictionaries: {
      ...head('dictionaries'),
      entries: [{ kind: 'role', from: ['占い'], to: '占い師' }],
    },
    classifier: {
      ...head('classifier'),
      embedderModel: 'fake-ngram-1',
      dim: 2,
      labels: ['co', 'chat'],
      weights: [1, 0, 0, 1],
      bias: [0, 0],
    },
  };
}
