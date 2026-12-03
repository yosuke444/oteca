import { it } from 'vitest';
import { ENABLED, runDuel } from './lib2';

/** 新しいおてあげ と 今あるおてあげ の1対1（0 番目） */
it.skipIf(!ENABLED)('1対1 0', () => runDuel(0), 24 * 60 * 60 * 1000);
