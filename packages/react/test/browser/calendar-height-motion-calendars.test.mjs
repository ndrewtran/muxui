import test from 'node:test';
import { checkKinds } from './calendar-height-motion-fixture.mjs';

// A Calendar's and a RangeCalendar's month height interpolates without changing semantics or reduced motion.
// calendar-height-motion-pickers.test.mjs checks the same in the date pickers' popovers.

test('Calendar and RangeCalendar month height interpolates without changing semantics or reduced motion', { timeout: 120_000 }, async () => {
  await checkKinds(['calendar', 'range']);
});
