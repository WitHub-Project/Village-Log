// @ts-check
import js from '@eslint/js';
import boundaries from 'eslint-plugin-boundaries';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/** 層（設計 3・PLAN §4）。scripts・eval・tests は層に入れず、制限しない。 */
const elements = [
  { type: 'domain', pattern: 'src/domain' },
  { type: 'app', pattern: 'src/app' },
  { type: 'storage', pattern: 'src/storage' },
  { type: 'workers', pattern: 'src/workers' },
  { type: 'ui', pattern: 'src/ui' },
];

const to = (/** @type {string[]} */ ...types) => ({ to: { element: { types } } });
const typeOnly = (/** @type {string} */ type) => ({
  to: { element: { type } },
  dependency: { kind: 'type' },
});
const external = (/** @type {string[]} */ ...sources) => ({
  to: { module: { origin: 'external', source: sources } },
});

/** domain で使ってはいけないブラウザ・実行環境の API（PLAN §0.3）。 */
const browserGlobals = [
  'window',
  'document',
  'navigator',
  'indexedDB',
  'crypto',
  'localStorage',
  'sessionStorage',
  'fetch',
  'self',
  'location',
  'performance',
].map((name) => ({ name, message: 'domain ではブラウザ API を使わない（引数で受け取る）' }));

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      '.stage/**',
      '.wrangler/**',
      'coverage/**',
      'node_modules/**',
      'playwright-report/**',
      'test-results/**',
      'content/**',
      'tests/fixtures/lint/**',
      'eval/out/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      'no-console': ['warn', { allow: ['warn', 'error', 'info'] }],
    },
  },
  {
    files: ['scripts/**', 'eval/**'],
    rules: { 'no-console': 'off' },
  },
  {
    files: ['**/*.js', '**/*.mjs'],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { boundaries },
    settings: {
      'boundaries/elements': elements,
      'boundaries/files': [{ pattern: '**/*.{test,spec,bench}.{ts,tsx}', category: 'test' }],
      'import/resolver': { typescript: { alwaysTryTypes: true } },
    },
    rules: {
      'boundaries/dependencies': [
        'error',
        {
          default: 'disallow',
          message:
            '{{ from.element.types.[0] }} から {{ to.element.types.[0] }} への依存は許されていない（PLAN §4・設計 3）',
          policies: [
            {
              from: { file: { categories: 'test' } },
              allow: [{ to: { element: { type: '*' } } }, { to: { module: { origin: '*' } } }],
            },
            {
              from: { element: { type: 'domain' } },
              allow: [
                to('domain'),
                {
                  ...external('@withub-project/witcore', '@withub-project/witcore/*'),
                  dependency: { kind: 'type' },
                },
              ],
            },
            {
              from: { element: { type: 'app' } },
              allow: [to('app', 'domain', 'storage', 'workers'), { to: { module: { origin: 'external' } } }],
            },
            {
              from: { element: { type: 'workers' } },
              allow: [to('workers', 'domain'), { to: { module: { origin: 'external' } } }],
            },
            {
              from: { element: { type: 'storage' } },
              allow: [to('storage'), typeOnly('domain'), external('dexie')],
            },
            {
              from: { element: { type: 'ui' } },
              allow: [
                to('ui', 'app'),
                typeOnly('domain'),
                external('preact', 'preact/*', '@preact/signals', 'wouter-preact', 'wouter-preact/*'),
              ],
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/domain/**/*.ts'],
    ignores: ['src/domain/**/*.{test,bench}.ts'],
    rules: {
      'no-restricted-globals': ['error', ...browserGlobals],
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(?!\\.{1,2}/|@domain/|@withub-project/witcore(/|$))',
              message: 'domain は domain の中と witcore の型だけに依存する（PLAN §4）',
            },
            {
              regex: '^@withub-project/witcore(/|$)',
              allowTypeImports: true,
              message: 'domain は witcore を import type でだけ使う（実体は引数で受け取る）',
            },
          ],
        },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'domain の乱数は Rng ポートを引数で受け取る' },
        { object: 'Date', property: 'now', message: 'domain では時刻を引数で受け取る' },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: 'domain では時刻を引数で受け取る',
        },
      ],
    },
  },
  {
    files: ['src/storage/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(?!\\.{1,2}/|@storage/|@domain/|dexie$)',
              message: 'storage が使ってよい外部パッケージは dexie だけ（PLAN §4）',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/ui/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(?!\\.{1,2}/|@ui/|@app/|@domain/|preact(/|$)|@preact/signals$|wouter-preact(/|$))',
              message:
                'ui が使ってよい外部パッケージは preact・@preact/signals・wouter-preact だけ（PLAN §4）',
            },
          ],
        },
      ],
    },
  },
  prettier,
);
