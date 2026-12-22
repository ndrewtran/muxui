import { browserEngines } from './harness.mjs';
import { orderRunTest } from './toast-support.mjs';

// Toast's queue with three toasts visible, in every engine MUXUI_BROWSER_ENGINES names: toasts keep their order through
// adds, removals, overflow past maxVisible and exits, and no survivor is moved. Its own file for time: the one-visible run
// is in toast-queue.test.mjs.

for (const engine of browserEngines()) orderRunTest(engine, 3);
