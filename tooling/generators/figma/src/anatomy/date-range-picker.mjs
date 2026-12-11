import { datePicker } from './shared/overlays.mjs';

/** @type {import('../anatomy.mjs').Anatomy} */
export default { family: 'date-range-picker', components: [datePicker({ name: 'DateRangePicker', block: 'muxui-date-range-picker', range: true })] };
