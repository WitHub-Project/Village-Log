import type { ClaimableRole, Gender, Personality, Regulation, Role } from '../types';
import type {
  AdviceLevel,
  AdviceRole,
  AdviceStage,
  AdviceType,
  ContradictionId,
  CpuLineCategory,
  CpuSlot,
  FeatureId,
  FindingSeverity,
  LineGender,
  UtteranceCategory,
} from './names';

/**
 * 配信データ（content/*.json）の型（設計 1.1-6・3。CNT-01）。
 * スキーマ（app/content/schema.ts）と一致することを型テストで保証する。
 */

export const CONTENT_SCHEMA_VERSION = 1;

export const CONTENT_KINDS = [
  'advices',
  'cpuLines',
  'personalities',
  'characters',
  'regulations',
  'rules',
  'dictionaries',
  'classifier',
] as const;
export type ContentKind = (typeof CONTENT_KINDS)[number];

/** どのファイルにも付ける見出し。 */
export interface ContentHeader<K extends ContentKind> {
  readonly kind: K;
  readonly schemaVersion: typeof CONTENT_SCHEMA_VERSION;
  /** 中身の版（例: '1.0.0'）。変えたら上げる。 */
  readonly contentVersion: string;
  /** 監修前の仮の値を含むか（リリースでは false にする。REL-03）。 */
  readonly draft: boolean;
}

/** 監修の記録。 */
export interface Review {
  readonly reviewer?: string;
  /** 承認日（YYYY-MM-DD）。 */
  readonly approvedAt?: string;
}

// ---- 発言アドバイス（advices.v1.json）----

/** アドバイスを使う条件（PLAN 付録B.1 の「使わない条件」を構造化したもの）。 */
export interface AdviceConditions {
  /** 自分がこの役職のときだけ使う。 */
  readonly requireSelfRole?: Role;
  /** 自分がこの役職のときは使わない。 */
  readonly excludeSelfRoles?: readonly Role[];
  /** 差し込み欄が埋まらないときは表示しない。 */
  readonly hideIfUnfilled?: boolean;
}

export interface Situation {
  /** 状況 ID（C01・W03 など）。 */
  readonly id: string;
  /** 状況タグ（日本語。状況 ID と1対1）。 */
  readonly tag: string;
  /** 想定場面（埋め込みで比べる文）。 */
  readonly scenes: readonly string[];
}

export interface Advice extends Review {
  /** 文 ID（A-0001）。 */
  readonly id: string;
  readonly role: AdviceRole;
  readonly type: AdviceType;
  readonly stage: AdviceStage;
  readonly level: AdviceLevel;
  readonly situationId: string;
  /** 本文（{占い師A} のような差し込み欄を含む）。 */
  readonly text: string;
  /** 差し込みなしの文（ないときは差し込みが埋まらなければ使わない）。 */
  readonly plainText?: string;
  /** 本文の差し込み欄（日本語の名前）。 */
  readonly slots: readonly string[];
  readonly conditions: AdviceConditions;
  /** 文の版（v1）。 */
  readonly version: string;
}

export interface AdvicesContent extends ContentHeader<'advices'> {
  readonly situations: readonly Situation[];
  readonly advices: readonly Advice[];
}

// ---- CPU のセリフ（cpu-lines.v2.json）----

/** セリフを使える役職（PLAN 付録B.2 の「使える役職」を構造化したもの）。条件がなければだれでも。 */
export interface LineRoleFilter {
  /** 本当の役職がこのどれかのときだけ。 */
  readonly trueRoles?: readonly Role[];
  /** この役職として振る舞っている（本物でも騙りでもよい）ときだけ。 */
  readonly actingAs?: ClaimableRole;
  /** actingAs が騙りのときだけ。 */
  readonly fakeOnly?: boolean;
  /** この役職として振る舞っていないときだけ。 */
  readonly notActingAs?: ClaimableRole;
}

export interface CpuLine extends Review {
  /** セリフ ID（L-001-B-M）。 */
  readonly id: string;
  readonly personality: Personality;
  readonly gender: LineGender;
  readonly text: string;
  readonly slots: readonly CpuSlot[];
  readonly version: string;
}

export interface CpuLineSet {
  /** セット ID（L-001）。 */
  readonly id: string;
  readonly category: CpuLineCategory;
  readonly situationTag: string;
  readonly roles: LineRoleFilter;
  readonly lines: readonly CpuLine[];
}

export interface CpuLinesContent extends ContentHeader<'cpuLines'> {
  readonly sets: readonly CpuLineSet[];
}

// ---- 性格（personalities.v1.json）----

export interface PersonalityParams {
  readonly id: Personality;
  /** 表示名（穏やか など）。 */
  readonly label: string;
  /** 一言でいうと（表示用）。 */
  readonly description: string;
  /** 一人称（表示用）。 */
  readonly firstPerson: { readonly male: string; readonly female: string };
  /** 相手の呼び方（san は「〇〇さん」、plain は呼び捨て）。 */
  readonly callStyle: 'san' | 'plain';
  /** 1ラウンドで発言する確率。 */
  readonly speakProbability: number;
  /** 疑いを口にする人狼度のしきい値（0〜1）。 */
  readonly suspicionThreshold: number;
  /** 疑うのに要る根拠の数（慎重は2）。 */
  readonly minEvidence: number;
  /** 意見の変えやすさ（0〜1。仮の数値で、調整の対象）。 */
  readonly opinionFlexibility: number;
  /** 人狼のときに占い師を騙る割合。 */
  readonly fakeSeerRateAsWolf: number;
  /** 狂人のときに騙る割合。 */
  readonly fakeRateAsMadman: number;
  /** 読み上げの声の目安（1 が標準）。 */
  readonly voice: { readonly pitch: number; readonly rate: number };
  /** チャットの色（#rrggbb）。 */
  readonly color: string;
}

export interface PersonalitiesContent extends ContentHeader<'personalities'> {
  readonly personalities: readonly PersonalityParams[];
}

// ---- キャラクター（characters.v1.json）----

export interface Character {
  readonly id: string;
  /** 表示名（カナ）。 */
  readonly name: string;
  readonly romaji: string;
  readonly gender: Gender;
  readonly personality: Personality;
  /** 副題（Gentle など）。 */
  readonly subtitle: string;
  /** 肖像の画像（public/ からの道。256px と 512px）。 */
  readonly portrait: { readonly small: string; readonly large: string };
  readonly color: string;
}

export interface CharactersContent extends ContentHeader<'characters'> {
  readonly characters: readonly Character[];
}

// ---- レギュレーション（regulations.v1.json）----

export interface RegulationPreset extends Regulation {
  /** ソロで選べるか（15人村はリアル支援だけ）。 */
  readonly solo: boolean;
  /** 監修前の仮案（DEC-08）。 */
  readonly draft: boolean;
}

export interface RegulationsContent extends ContentHeader<'regulations'> {
  /** 初期値のプリセットの id。 */
  readonly defaultId: string;
  readonly presets: readonly RegulationPreset[];
}

// ---- 推理とアドバイスの設定値（rules.v1.json）----

export interface ContradictionRule {
  readonly severity: FindingSeverity;
  readonly enabled: boolean;
  /** 無効にするレギュレーションの id。 */
  readonly disabledFor: readonly string[];
  /** 表示文の型（{A} などを差し込む）。 */
  readonly message: string;
}

export interface FeatureRule {
  /** 人狼らしさの倍率（1より大きいと人狼らしい）。 */
  readonly multiplier: number;
  /** 根拠の表示文の型。 */
  readonly reason: string;
}

export interface RulesContent extends ContentHeader<'rules'> {
  readonly contradictions: Readonly<Record<ContradictionId, ContradictionRule>>;
  readonly features: Readonly<Record<FeatureId, FeatureRule>>;
  /** ラインの辺の重み（設計 6.5）。 */
  readonly lineWeights: {
    readonly defend: number;
    readonly agree: number;
    readonly sameVote: number;
    readonly suspect: number;
  };
  readonly thresholds: {
    /** これ以上の確信度の抽出は確定にする。 */
    readonly autoConfirm: number;
    /** これ未満の分類は「その他」にする。 */
    readonly classify: number;
  };
  /** 人狼度の表示の刻み（0.05）。 */
  readonly displayStep: number;
  /** 役職の本物が潜伏している内訳の重み（0〜1。ADR 0005）。 */
  readonly hiddenRoleWeights: { readonly seer: number; readonly medium: number; readonly knight: number };
  /** アドバイスの採点の重み（設計 7.2）。 */
  readonly adviceWeights: {
    readonly situation: number;
    readonly similarity: number;
    readonly pendingAction: number;
    readonly contradiction: number;
    readonly recentlyShown: number;
  };
  /** 同じ文を減点する時間（ミリ秒）。 */
  readonly recentWindowMs: number;
}

// ---- 言い換え辞書（dictionaries.v1.json）----

export const DICTIONARY_KINDS = ['synonym', 'role', 'color', 'vote', 'co'] as const;
export type DictionaryKind = (typeof DICTIONARY_KINDS)[number];

export interface DictionaryEntry {
  readonly kind: DictionaryKind;
  /** 言い換える前の表記（ひとつ以上）。 */
  readonly from: readonly string[];
  /** そろえた表記。 */
  readonly to: string;
}

export interface DictionariesContent extends ContentHeader<'dictionaries'> {
  readonly entries: readonly DictionaryEntry[];
}

// ---- 発言分類の層（classifier.v1.json）----

export interface ClassifierContent extends ContentHeader<'classifier'> {
  /** 学習に使った埋め込みのモデルの版（witcore の版と合わせる）。 */
  readonly embedderModel: string;
  readonly dim: number;
  readonly labels: readonly UtteranceCategory[];
  /** 線形層の重み（labels.length × dim を行ごとに並べたもの）。 */
  readonly weights: readonly number[];
  readonly bias: readonly number[];
}

// ---- 目録（manifest.json）----

export interface ManifestFile {
  readonly kind: ContentKind;
  readonly contentVersion: string;
  /** content/ からの道（advices.v1.json）。 */
  readonly path: string;
  /** 中身の SHA-256（16進の小文字）。 */
  readonly sha256: string;
  readonly bytes: number;
  readonly draft: boolean;
}

export interface Manifest {
  readonly schemaVersion: typeof CONTENT_SCHEMA_VERSION;
  readonly files: readonly ManifestFile[];
}

export type ContentOf<K extends ContentKind> = {
  advices: AdvicesContent;
  cpuLines: CpuLinesContent;
  personalities: PersonalitiesContent;
  characters: CharactersContent;
  regulations: RegulationsContent;
  rules: RulesContent;
  dictionaries: DictionariesContent;
  classifier: ClassifierContent;
}[K];
