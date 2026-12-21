/**
 * ロゴからアプリのアイコンを作る（REL-02）。public/icons/ に書く。
 *
 *   pnpm assets:icons
 *
 * - icon-192.png・icon-512.png: 黒い背景の上にロゴ（any）
 * - maskable-512.png: 安全域（中央の80%）に収まるよう小さめに置く（maskable）
 * - apple-touch-icon.png（180px）
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';

const root = resolve(import.meta.dirname, '../..');
const logo = resolve(root, 'assets-src/brand/logo-white.png');
const out = resolve(root, 'public/icons');
const BG = { r: 11, g: 11, b: 13, alpha: 1 };

async function icon(size: number, scale: number, file: string) {
  const inner = Math.round(size * scale);
  const mark = await sharp(logo)
    .resize(inner, inner, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: BG } })
    .composite([{ input: mark, gravity: 'center' }])
    .png({ compressionLevel: 9 })
    .toFile(resolve(out, file));
  console.info(`${file}（${size}px）`);
}

mkdirSync(out, { recursive: true });
await icon(192, 0.86, 'icon-192.png');
await icon(512, 0.86, 'icon-512.png');
await icon(512, 0.6, 'maskable-512.png');
await icon(180, 0.8, 'apple-touch-icon.png');
