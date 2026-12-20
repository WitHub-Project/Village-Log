import readXlsxFile from 'read-excel-file/node';

/** シートの1行（見出しの名前 → 値の文字列）と、元の行番号（1始まり。見出しが1行目）。 */
export interface SheetRow {
  readonly row: number;
  readonly cells: Readonly<Record<string, string>>;
}

export interface Workbook {
  readonly path: string;
  sheetNames(): string[];
  /** 見出し行（1行目）をキーにした行。空の行は飛ばす。 */
  rows(sheet: string): SheetRow[];
  /** そのままの表（文字列）。 */
  table(sheet: string): string[][];
}

const toText = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return JSON.stringify(v);
};

/** xlsx を読む（read-excel-file 9）。 */
export async function readWorkbook(path: string): Promise<Workbook> {
  const sheets = await readXlsxFile(path);
  const byName = new Map(sheets.map((s) => [s.sheet, s.data.map((r) => r.map(toText))]));
  const table = (sheet: string): string[][] => {
    const t = byName.get(sheet);
    if (!t) throw new Error(`${path}: シート「${sheet}」がない（あるのは ${[...byName.keys()].join('・')}）`);
    return t;
  };
  return {
    path,
    sheetNames: () => [...byName.keys()],
    table,
    rows(sheet) {
      const [header, ...body] = table(sheet);
      if (!header) return [];
      const out: SheetRow[] = [];
      body.forEach((cells, i) => {
        if (cells.every((c) => c === '')) return;
        out.push({ row: i + 2, cells: Object.fromEntries(header.map((h, j) => [h, cells[j] ?? ''])) });
      });
      return out;
    },
  };
}

/** 変換の誤り（ファイル・シート・行番号つき）。 */
export class ContentError extends Error {
  constructor(
    readonly where: string,
    message: string,
  ) {
    super(`${where}: ${message}`);
    this.name = 'ContentError';
  }
}
