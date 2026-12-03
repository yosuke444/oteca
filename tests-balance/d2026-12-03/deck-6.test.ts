import { it } from 'vitest';
import { ENABLED, runPart } from './lib2';

/** デッキに入れた時の強さ（6 番目。13 に分けて同時に動かす） */
it.skipIf(!ENABLED)('デッキ 6', () => runPart(6), 24 * 60 * 60 * 1000);
