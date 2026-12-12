import { segmentField } from './shared/fields.mjs';

/** @type {import('../anatomy.mjs').Anatomy} */
export default segmentField({
  family: 'time-field',
  name: 'TimeField',
  value: '09:30',
  count: 5,
  // React Aria wraps a time in invisible direction-isolate literals, which the library draws as empty segments.
  empty: [0, 4],
  notes: ['React Aria wraps the hour and minute in invisible direction-isolate literals; the first and last segments are drawn empty, as in the library.'],
});
