// expect: none
import type { Thing } from '../domain/thing';
import { useCase } from '../app/use-case';
export const x: Thing = { id: String(useCase) };
