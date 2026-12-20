/**
 * キャラクターの肖像を合成画像から切り出す（CNT-06）。座標は crop-table.json。
 * 個別の原画が届いたら、この表か元画像を差し替える。
 *
 *   pnpm assets:characters            public/characters/<id>-<size>.webp を作る
 *   pnpm assets:characters --contact  確認用に並べた画像を eval/out/characters-contact.png に作る
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';
import table from './crop-table.json';

const root = resolve(import.meta.dirname, '../..');

export interface CropCard {
  readonly id: string;
  readonly left: number;
  readonly top: number;
}

export const portraitPath = (id: string, size: number) => `characters/${id}-${size}.webp`;

/** 表が元画像の中に収まり、id が重ならないか。 */
export function checkTable(t: typeof table): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const c of t.cards) {
    if (ids.has(c.id)) errors.push(`${c.id} が重なっている`);
    ids.add(c.id);
    if (c.left < 0 || c.top < 0 || c.left + t.size > t.width || c.top + t.size > t.height)
      errors.push(`${c.id} が元画像からはみ出す`);
  }
  return errors;
}

async function main() {
  const errors = checkTable(table);
  if (errors.length) throw new Error(errors.join('\n'));
  const source = resolve(root, table.source);
  const outDir = resolve(root, 'public/characters');
  mkdirSync(outDir, { recursive: true });
  const crops: Buffer[] = [];
  for (const c of table.cards) {
    const region = { left: c.left, top: c.top, width: table.size, height: table.size };
    for (const size of table.sizes)
      await sharp(source)
        .extract(region)
        .resize(size, size, { kernel: 'lanczos3' })
        .webp({ quality: 82, effort: 6 })
        .toFile(resolve(root, 'public', portraitPath(c.id, size)));
    crops.push(await sharp(source).extract(region).resize(256, 256).png().toBuffer());
  }
  console.info(`${table.cards.length} 人 × ${table.sizes.length} 枚を public/characters/ に作った`);
  if (process.argv.includes('--contact')) {
    mkdirSync(resolve(root, 'eval/out'), { recursive: true });
    await sharp({ create: { width: 256 * 6, height: 256 * 2, channels: 3, background: '#000' } })
      .composite(crops.map((input, i) => ({ input, left: (i % 6) * 256, top: Math.floor(i / 6) * 256 })))
      .png()
      .toFile(resolve(root, 'eval/out/characters-contact.png'));
    console.info('eval/out/characters-contact.png を作った');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) await main();
