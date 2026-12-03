import { it } from 'vitest';
import { ENABLED, runPart } from './lib2';

/** デッキに入れた時の強さ（5 番目。13 に分けて同時に動かす） */
it.skipIf(!ENABLED)('デッキ 5', () => runPart(5), 24 * 60 * 60 * 1000);
