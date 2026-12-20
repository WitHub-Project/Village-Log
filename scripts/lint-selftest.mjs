// lint の違反の見本（tests/fixtures/lint）を ESLint にかけ、
// 各ファイル先頭の「// expect: 規則, 規則」と検出結果が一致することを確かめる（BASE-05）。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixtures = fileURLToPath(new URL('../tests/fixtures/lint/', import.meta.url));

const eslint = new ESLint({
  cwd: fixtures,
  overrideConfigFile: `${root}eslint.config.js`,
  ignore: false,
  overrideConfig: [{ files: ['**/*.ts'], ...tseslint.configs.disableTypeChecked }],
});

const results = await eslint.lintFiles(['src/**/*.ts']);
let failures = 0;
for (const r of results) {
  const header = readFileSync(r.filePath, 'utf8').split('\n')[0] ?? '';
  const m = /^\/\/ expect: (.+)$/.exec(header.trim());
  const rel = r.filePath.slice(fixtures.length).replaceAll('\\', '/');
  if (!m) {
    console.error(`NG ${rel}: 先頭に // expect: がない`);
    failures++;
    continue;
  }
  const expected = m[1] === 'none' ? [] : m[1].split(',').map((s) => s.trim());
  const found = [...new Set(r.messages.map((x) => x.ruleId ?? `fatal: ${x.message}`))];
  const missing = expected.filter((e) => !found.includes(e));
  const unexpected = found.filter((f) => !expected.includes(f));
  if (missing.length || unexpected.length) {
    failures++;
    console.error(`NG ${rel}: 期待 [${expected.join(', ')}] / 検出 [${found.join(', ')}]`);
    for (const msg of r.messages)
      console.error(`     ${msg.line}:${msg.column} ${msg.ruleId}: ${msg.message}`);
  } else {
    console.info(`ok ${rel}: [${expected.join(', ') || 'none'}]`);
  }
}
if (results.length === 0) failures++;
console.info(`${results.length} files, ${failures} failures`);
process.exit(failures ? 1 : 0);
