import * as v from 'valibot';
import {
  ADVICE_LEVELS,
  ADVICE_STAGES,
  ADVICE_TYPES,
  CONTENT_KINDS,
  CONTENT_SCHEMA_VERSION,
  CONTRADICTION_IDS,
  CPU_LINE_CATEGORIES,
  CPU_SLOTS,
  DICTIONARY_KINDS,
  FEATURE_IDS,
  FINDING_SEVERITIES,
  LINE_GENDERS,
  UTTERANCE_CATEGORIES,
  type ContentKind,
  type ContentOf,
} from '@domain/content';
import { CLAIMABLE_ROLES, PERSONALITIES, ROLES } from '@domain/types';

/**
 * 配信データの Valibot スキーマ（CNT-01）。読み込み（APP-01）と変換（CNT-02）の両方で検査に使う。
 * 出力の型が domain/content/types.ts と一致することは schema.test.ts の型テストで確かめる。
 */

const text = v.pipe(v.string(), v.nonEmpty());
const probability = v.pipe(v.number(), v.minValue(0), v.maxValue(1));
const count = v.pipe(v.number(), v.integer(), v.minValue(0));
const version = v.pipe(v.string(), v.regex(/^\d+\.\d+\.\d+$/, '版は 1.2.3 の形'));
const hexColor = v.pipe(v.string(), v.regex(/^#[0-9a-f]{6}$/, '色は #rrggbb'));
const date = v.pipe(v.string(), v.regex(/^\d{4}-\d{2}-\d{2}$/, '日付は YYYY-MM-DD'));
const role = v.picklist(ROLES);
const claimable = v.picklist(CLAIMABLE_ROLES);
const personality = v.picklist(PERSONALITIES);
const gender = v.picklist(['male', 'female']);
const list = <T extends v.GenericSchema>(item: T) => v.array(item);
/** 全キーがそろった記録。 */
const fullRecord = <K extends string, T extends v.GenericSchema>(keys: readonly K[], item: T) =>
  v.strictObject(Object.fromEntries(keys.map((k) => [k, item])) as { [P in K]: T });

const header = <K extends ContentKind>(kind: K) => ({
  kind: v.literal(kind),
  schemaVersion: v.literal(CONTENT_SCHEMA_VERSION),
  contentVersion: version,
  draft: v.boolean(),
});

const review = {
  reviewer: v.exactOptional(text),
  approvedAt: v.exactOptional(date),
};

// ---- advices ----

export const AdvicesSchema = v.pipe(
  v.strictObject({
    ...header('advices'),
    situations: list(v.strictObject({ id: v.pipe(v.string(), v.regex(/^[A-Z]\d{2}$/)), tag: text, scenes: list(text) })),
    advices: list(
      v.strictObject({
        id: v.pipe(v.string(), v.regex(/^A-\d{4}$/)),
        role: v.picklist([...ROLES, 'all']),
        type: v.picklist(ADVICE_TYPES),
        stage: v.picklist(ADVICE_STAGES),
        level: v.picklist(ADVICE_LEVELS),
        situationId: text,
        text,
        plainText: v.exactOptional(text),
        slots: list(text),
        conditions: v.strictObject({
          requireSelfRole: v.exactOptional(role),
          excludeSelfRoles: v.exactOptional(list(role)),
          hideIfUnfilled: v.exactOptional(v.boolean()),
        }),
        version: text,
        ...review,
      }),
    ),
  }),
  v.check((c) => {
    const ids = new Set(c.situations.map((s) => s.id));
    return c.advices.every((a) => ids.has(a.situationId));
  }, '状況 ID が situations にない文がある'),
  v.check((c) => new Set(c.advices.map((a) => a.id)).size === c.advices.length, '文 ID が重複している'),
);

// ---- cpuLines ----

export const CpuLinesSchema = v.pipe(
  v.strictObject({
    ...header('cpuLines'),
    sets: list(
      v.strictObject({
        id: v.pipe(v.string(), v.regex(/^L-\d{3}$/)),
        category: v.picklist(CPU_LINE_CATEGORIES),
        situationTag: text,
        roles: v.strictObject({
          trueRoles: v.exactOptional(list(role)),
          actingAs: v.exactOptional(claimable),
          fakeOnly: v.exactOptional(v.boolean()),
          notActingAs: v.exactOptional(claimable),
        }),
        lines: v.pipe(
          list(
            v.strictObject({
              id: v.pipe(v.string(), v.regex(/^L-\d{3}-[A-Z](-[MF])?$/)),
              personality,
              gender: v.picklist(LINE_GENDERS),
              text,
              slots: list(v.picklist(CPU_SLOTS)),
              version: text,
              ...review,
            }),
          ),
          v.nonEmpty(),
        ),
      }),
    ),
  }),
  v.check((c) => new Set(c.sets.map((s) => s.id)).size === c.sets.length, 'セット ID が重複している'),
);

// ---- personalities ----

export const PersonalitiesSchema = v.pipe(
  v.strictObject({
    ...header('personalities'),
    personalities: list(
      v.strictObject({
        id: personality,
        label: text,
        description: text,
        firstPerson: v.strictObject({ male: text, female: text }),
        callStyle: v.picklist(['san', 'plain']),
        speakProbability: probability,
        suspicionThreshold: probability,
        minEvidence: count,
        opinionFlexibility: probability,
        fakeSeerRateAsWolf: probability,
        fakeRateAsMadman: probability,
        voice: v.strictObject({
          pitch: v.pipe(v.number(), v.minValue(0.5), v.maxValue(2)),
          rate: v.pipe(v.number(), v.minValue(0.5), v.maxValue(2)),
        }),
        color: hexColor,
      }),
    ),
  }),
  v.check(
    (c) => PERSONALITIES.every((p) => c.personalities.filter((x) => x.id === p).length === 1),
    '性格4種がちょうど1つずつない',
  ),
);

// ---- characters ----

export const CharactersSchema = v.pipe(
  v.strictObject({
    ...header('characters'),
    characters: list(
      v.strictObject({
        id: v.pipe(v.string(), v.regex(/^[a-z][a-z0-9-]*$/)),
        name: text,
        romaji: text,
        gender,
        personality,
        subtitle: text,
        portrait: v.strictObject({ small: text, large: text }),
        color: hexColor,
      }),
    ),
  }),
  v.check((c) => new Set(c.characters.map((x) => x.id)).size === c.characters.length, 'キャラクター ID が重複している'),
);

// ---- regulations ----

export const RegulationSchema = v.strictObject({
  id: text,
  name: text,
  roles: fullRecord(ROLES, count),
  firstNightSeer: v.picklist(['random-white', 'free', 'none']),
  firstNightAttack: v.boolean(),
  consecutiveGuard: v.boolean(),
  villagersNeverLie: v.boolean(),
  runoffTie: v.picklist(['none', 'random']),
});

export const RegulationsSchema = v.pipe(
  v.strictObject({
    ...header('regulations'),
    defaultId: text,
    presets: list(
      v.strictObject({
        ...RegulationSchema.entries,
        solo: v.boolean(),
        draft: v.boolean(),
      }),
    ),
  }),
  v.check((c) => c.presets.some((p) => p.id === c.defaultId), '初期値のプリセットがない'),
  v.check((c) => new Set(c.presets.map((p) => p.id)).size === c.presets.length, 'プリセットの id が重複している'),
);

// ---- rules ----

export const RulesSchema = v.strictObject({
  ...header('rules'),
  contradictions: fullRecord(
    CONTRADICTION_IDS,
    v.strictObject({
      severity: v.picklist(FINDING_SEVERITIES),
      enabled: v.boolean(),
      disabledFor: list(text),
      message: text,
    }),
  ),
  features: fullRecord(
    FEATURE_IDS,
    v.strictObject({ multiplier: v.pipe(v.number(), v.minValue(0.1), v.maxValue(10)), reason: text }),
  ),
  lineWeights: v.strictObject({ defend: v.number(), agree: v.number(), sameVote: v.number(), suspect: v.number() }),
  thresholds: v.strictObject({ autoConfirm: probability, classify: probability }),
  displayStep: v.pipe(v.number(), v.minValue(0.01), v.maxValue(0.5)),
  hiddenRoleWeights: v.strictObject({
    seer: v.pipe(v.number(), v.gtValue(0), v.maxValue(1)),
    medium: v.pipe(v.number(), v.gtValue(0), v.maxValue(1)),
    knight: v.pipe(v.number(), v.gtValue(0), v.maxValue(1)),
  }),
  adviceWeights: v.strictObject({
    situation: v.number(),
    similarity: v.number(),
    pendingAction: v.number(),
    contradiction: v.number(),
    recentlyShown: v.number(),
  }),
  recentWindowMs: count,
});

// ---- dictionaries ----

export const DictionariesSchema = v.strictObject({
  ...header('dictionaries'),
  entries: list(v.strictObject({ kind: v.picklist(DICTIONARY_KINDS), from: v.pipe(list(text), v.nonEmpty()), to: text })),
});

// ---- classifier ----

export const ClassifierSchema = v.pipe(
  v.strictObject({
    ...header('classifier'),
    embedderModel: text,
    dim: v.pipe(v.number(), v.integer(), v.minValue(1)),
    labels: v.pipe(list(v.picklist(UTTERANCE_CATEGORIES)), v.nonEmpty()),
    weights: list(v.pipe(v.number(), v.finite())),
    bias: list(v.pipe(v.number(), v.finite())),
  }),
  v.check((c) => c.weights.length === c.labels.length * c.dim, '重みの数が labels × dim と違う'),
  v.check((c) => c.bias.length === c.labels.length, 'バイアスの数が labels と違う'),
);

// ---- manifest ----

export const ManifestSchema = v.strictObject({
  schemaVersion: v.literal(CONTENT_SCHEMA_VERSION),
  files: list(
    v.strictObject({
      kind: v.picklist(CONTENT_KINDS),
      contentVersion: version,
      path: v.pipe(v.string(), v.regex(/^[a-z0-9.-]+\.json$/)),
      sha256: v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/)),
      bytes: count,
      draft: v.boolean(),
    }),
  ),
});

export const CONTENT_SCHEMAS = {
  advices: AdvicesSchema,
  cpuLines: CpuLinesSchema,
  personalities: PersonalitiesSchema,
  characters: CharactersSchema,
  regulations: RegulationsSchema,
  rules: RulesSchema,
  dictionaries: DictionariesSchema,
  classifier: ClassifierSchema,
} as const;

export type ContentIssue = { readonly path: string; readonly message: string };

/** 配信データを検査する。失敗したら、どこが違うかの一覧を返す。 */
export function parseContent<K extends ContentKind>(
  kind: K,
  data: unknown,
): { ok: true; value: ContentOf<K> } | { ok: false; issues: ContentIssue[] } {
  const r = v.safeParse(CONTENT_SCHEMAS[kind] as v.GenericSchema, data);
  if (r.success) return { ok: true, value: r.output as ContentOf<K> };
  return {
    ok: false,
    issues: r.issues.map((i) => ({ path: v.getDotPath(i) ?? '(root)', message: i.message })),
  };
}
