import { it } from 'vitest';
import { ENABLED, runPart } from './lib2';

/** デッキに入れた時の強さ（7 番目。13 に分けて同時に動かす） */
it.skipIf(!ENABLED)('デッキ 7', () => runPart(7), 24 * 60 * 60 * 1000);
