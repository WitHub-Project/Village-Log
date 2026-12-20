# lint の違反の見本

`pnpm lint:selftest` が、各ファイルの先頭の `// expect:` に書いた規則の違反を ESLint が検出することを確かめる（BASE-05）。`// expect: none` は違反がないことを確かめる。通常の `pnpm lint` と `pnpm typecheck` の対象からは外している。
