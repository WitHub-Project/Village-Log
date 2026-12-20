// expect: none
import { thing } from '../domain/thing';
import { db } from '../storage/db';
export const useCase = thing + db.length;
