import { it } from 'vitest';
import { ENABLED, runDuel } from './lib2';

/** 新しいおてあげ と 今あるおてあげ の1対1（1 番目） */
it.skipIf(!ENABLED)('1対1 1', () => runDuel(1), 24 * 60 * 60 * 1000);
