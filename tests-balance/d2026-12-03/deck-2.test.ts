import { it } from 'vitest';
import { ENABLED, runPart } from './lib2';

/** デッキに入れた時の強さ（2 番目。13 に分けて同時に動かす） */
it.skipIf(!ENABLED)('デッキ 2', () => runPart(2), 24 * 60 * 60 * 1000);
