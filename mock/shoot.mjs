import { chromium } from '@playwright/test';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 390, height: 896 }, deviceScaleFactor: 2 });
for (const s of (process.env.S || 'A1,A2,A3,A4,B1,B2,C1,C2').split(',')) {
  await p.goto(`file://${process.cwd()}/mock/index.html?s=${s}`);
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: `mock/shots/${s}.png` });
}
await b.close();
