import test from 'node:test';
import { checkKinds } from './calendar-height-motion-fixture.mjs';

// A DatePicker's and a DateRangePicker's calendar month height interpolates in its popover without changing
// semantics or reduced motion. calendar-height-motion-calendars.test.mjs checks the same in the bare calendars.

test('DatePicker and DateRangePicker popover month height interpolates without changing semantics or reduced motion', { timeout: 120_000 }, async () => {
  await checkKinds(['picker', 'range-picker']);
});
