// expect: @typescript-eslint/no-restricted-imports
import { readFileSync } from 'node:fs';
export const read = readFileSync;
