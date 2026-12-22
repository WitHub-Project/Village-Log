/**
 * npm から取ってこられない場所で、TypeScript のまま動かすための入口（CPU-17）。
 *
 *   node --import ./scripts/offline/register.mjs eval/selfplay/cli.ts --games 100
 *
 * Node 24 の型の取り除きを使う。別名（@domain/* など）と拡張子のない読み込みは hooks.mjs が解決する。
 * node_modules があるときは pnpm のコマンドを使う（こちらは使わない）。
 */
import { register } from 'node:module';

register('./hooks.mjs', import.meta.url);
