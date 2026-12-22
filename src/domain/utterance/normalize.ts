import type { DictionaryEntry } from '../content';
import type { PlayerId } from '../types';

/**
 * 表記の正規化と名前の照合（設計 7.1-1、仕様 4。NLU-01）。照合と抽出のための形にそろえる（表示には元の文を使う）。
 * NFKC → カタカナをひらがなに → 長音のゆれを「ー」に → 空白を除く → 小文字。
 */

/** カタカナをひらがなに寄せる（ヴ・ヵ・ヶを含む）。 */
export function foldKana(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    out += c >= 0x30a1 && c <= 0x30f6 ? String.fromCodePoint(c - 0x60) : ch;
  }
  return out;
}

/** かなの後の長音のゆれ（ASCII のハイフンやチルダは、かなの後だけ長音とみなす）。 */
const LONG_VOWELS = /(?<=[\u3041-\u3096ー])[-~‐‑‒–—―−〜～ｰ]/g;
const SPACES = /[\s\u3000]+/g;

export function normalize(text: string): string {
  return foldKana(text.normalize('NFKC'))
    .replace(LONG_VOWELS, 'ー')
    .replace(/ー{2,}/g, 'ー')
    .replace(SPACES, '')
    .toLowerCase();
}

/** 言い換え辞書（長い表記から先に置き換える）。 */
export interface Dictionary {
  readonly pairs: readonly (readonly [from: string, to: string])[];
}

export function compileDictionary(entries: readonly DictionaryEntry[]): Dictionary {
  const pairs = new Map<string, string>();
  const targets = new Set<string>();
  for (const e of entries) {
    const to = normalize(e.to);
    targets.add(to);
    for (const f of e.from) {
      const from = normalize(f);
      if (from && from !== to) pairs.set(from, to);
    }
  }
  // そろえた後の表記はそのまま残す（「人狼」の「狼」を「人狼」に置き換えて「人人狼」にしない）
  for (const t of targets) if (t && !pairs.has(t)) pairs.set(t, t);
  return { pairs: [...pairs.entries()].sort((a, b) => b[0].length - a[0].length || (a[0] < b[0] ? -1 : 1)) };
}

/** 正規化した文に辞書を当てる（左から、その位置で最も長く一致する表記を置き換える。置き換えた部分は再び置き換えない）。 */
export function applyDictionary(text: string, dict: Dictionary): string {
  let out = '';
  let i = 0;
  outer: while (i < text.length) {
    for (const [from, to] of dict.pairs)
      if (text.startsWith(from, i)) {
        out += to;
        i += from.length;
        continue outer;
      }
    out += text[i];
    i++;
  }
  return out;
}

/** 正規化と辞書をまとめて当てる。 */
export function canonical(text: string, dict?: Dictionary): string {
  const n = normalize(text);
  return dict ? applyDictionary(n, dict) : n;
}

/** 編集距離（max を超えたら max + 1 を返して打ち切る）。 */
export function editDistance(a: string, b: string, max = Infinity): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length]!;
}

export interface NameEntry {
  readonly id: PlayerId;
  readonly name: string;
  /** 読み（音声認識の補正用。ひらがな）。 */
  readonly reading?: string;
}

export interface NameMatch {
  readonly id: PlayerId;
  /** 正規化した文での位置。 */
  readonly start: number;
  readonly end: number;
  /** 編集距離（0 なら完全一致）。 */
  readonly distance: number;
}

/** 名前の表記ゆれを許す長さ（これより短い名前は完全一致だけ）。 */
export const FUZZY_MIN_LENGTH = 3;

/** 敬称（表記ゆれの一致は、敬称が続くときだけ認める）。 */
const HONORIFIC_AFTER = /^(?:さん|くん|ちゃん|さま|様|氏|殿)/;
/** ひらがな2文字以下の名前は、敬称か助詞が続くときだけ名前とみなす（「はない」の「はな」を取らない）。 */
const SHORT_NAME_TAIL = /^(?:さん|くん|ちゃん|さま|様|氏|殿|は|が|を|に|へ|と|の|も|、|,|。|!|\?|$)/;
const isShortKana = (v: string): boolean => v.length <= 2 && /^[\u3041-\u3096ー]+$/.test(v);
const KANJI_DIGITS = '一二三四五六七八九';
/** 番号の漢字の書き方（1〜99）。 */
function kanjiNumber(n: number): string {
  const tens = Math.floor(n / 10);
  return (
    (tens > 1 ? KANJI_DIGITS[tens - 1]! : '') +
    (tens > 0 ? '十' : '') +
    (n % 10 ? KANJI_DIGITS[(n % 10) - 1]! : '')
  );
}
/** 番号の後が、番号で呼んだ形か（「3番さん」「3さん」。「3人」「3日目」「3番目」は違う）。 */
const NUMBER_CALLED = /^(?:番(?!目|手)|(?=さん|くん|ちゃん|さま|様|氏|殿))/;

/**
 * 番号だけの名前（名前を書かなかった席。UX-16）を探す。「3番」「三番」か、敬称の付いた「3さん」だけを名前とみなす。
 * 「一番」は「いちばん」の意味で使うことが多いので、敬称か助詞が続く「1番」と、敬称の付いた「一番」だけにする。
 */
function findNumber(text: string, entry: NameEntry, digits: string): NameMatch[] {
  const n = Number(digits);
  const found: NameMatch[] = [];
  for (const v of n >= 1 && n <= 99 ? [digits, kanjiNumber(n)] : [digits]) {
    const kanji = v !== digits;
    for (let start = text.indexOf(v); start >= 0; start = text.indexOf(v, start + 1)) {
      if (start > 0 && (kanji ? /[一二三四五六七八九十]/ : /[0-9.]/).test(text[start - 1]!)) continue;
      const called = NUMBER_CALLED.exec(text.slice(start + v.length));
      if (!called) continue;
      const end = start + v.length + called[0].length;
      if (n === 1 && !(kanji ? HONORIFIC_AFTER : SHORT_NAME_TAIL).test(text.slice(end))) continue;
      found.push({ id: entry.id, start, end, distance: 0 });
    }
  }
  return found;
}

/** 長音のゆれを除いた形（「ゆうま」と「ゆーま」をそろえる）。 */
const looseKey = (s: string): string =>
  s.replace(/ー/g, '').replace(/(?<=[うくすつぬふむゆるぐずづぶぷおこそとのほもよろごぞどぼぽょゅ])う/g, '');

/**
 * 文の中のプレイヤー名を探す（名前と読みで）。長音のゆれは完全一致とみなし、編集距離1の表記ゆれは
 * 3文字以上の名前で、敬称が続くときだけ認める（「あります」を「ありす」と取らない）。重なる一致は、距離が小さく長いものを残す。
 * text は normalize（と辞書）を当てた文。
 */
export function findNames(text: string, names: readonly NameEntry[]): NameMatch[] {
  const found: NameMatch[] = [];
  for (const entry of names) {
    const variants = [...new Set([entry.name, entry.reading].filter((v): v is string => !!v).map(normalize))];
    for (const v of variants) {
      if (/^[0-9]+$/.test(v)) {
        found.push(...findNumber(text, entry, v));
        continue;
      }
      const fuzzy = v.length >= FUZZY_MIN_LENGTH;
      const loose = looseKey(v);
      const needsTail = isShortKana(v);
      for (let start = 0; start < text.length; start++)
        for (const len of [v.length, v.length - 1, v.length + 1]) {
          if (len <= 0 || start + len > text.length) continue;
          const slice = text.slice(start, start + len);
          if (slice === v || (loose.length >= 2 && looseKey(slice) === loose)) {
            if (needsTail && !SHORT_NAME_TAIL.test(text.slice(start + len))) continue;
            found.push({ id: entry.id, start, end: start + len, distance: 0 });
            continue;
          }
          if (!fuzzy || !HONORIFIC_AFTER.test(text.slice(start + len))) continue;
          if (editDistance(slice, v, 1) <= 1)
            found.push({ id: entry.id, start, end: start + len, distance: 1 });
        }
    }
  }
  found.sort((a, b) => a.distance - b.distance || b.end - b.start - (a.end - a.start) || a.start - b.start);
  const kept: NameMatch[] = [];
  for (const m of found) if (!kept.some((k) => m.start < k.end && k.start < m.end)) kept.push(m);
  return kept.sort((a, b) => a.start - b.start);
}
