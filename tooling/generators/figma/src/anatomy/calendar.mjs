import { framedText } from './shared/common.mjs';
import { CALENDAR_MONTH, calendarParts } from './shared/overlays.mjs';

const selected = { defaultValue: CALENDAR_MONTH.date };
// Wednesday 12 August carries the interactions. A standalone Calendar's cells name no date, so the fixture focuses
// that date: React Aria gives the focused date's cell the grid's one tab stop, wherever the locale places it.
const INTERACTION_DATE = '2026-08-12';
const interactionCell = ".muxui-calendar .muxui-calendar__cell[tabindex='0']";

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'calendar',
  components: [{
    name: 'Calendar',
    component: 'Calendar',
    axes: [],
    // The library's default variant shows no selected date.
    rest: 'empty',
    states: ['empty', 'default', 'hovered', 'focus-visible', 'disabled', 'limited', 'read-only', ['selected', 'hovered']],
    semantics: { selected, disabled: { disabled: true }, 'read-only': { readOnly: true } },
    scenarios: { default: selected, limited: { minValue: '2026-08-05', maxValue: '2026-08-25' } },
    // Hover and focus land on 12 August; selected-hovered hovers the selected date, Friday 14 August. States without an
    // interaction force nothing, and target the calendar, which every state renders.
    stateTarget: (variant) => {
      if (variant.state === 'selected-hovered') return '.muxui-calendar .muxui-calendar__cell[data-muxui-state-selected]';
      return ['hovered', 'focus-visible'].includes(variant.state) ? interactionCell : '.muxui-calendar';
    },
    fixture: { label: 'Label', focusedValue: INTERACTION_DATE },
    properties: [
      { name: 'Show label', type: 'BOOLEAN', part: 'label', default: true },
      { name: 'Label', type: 'TEXT', part: 'label-text' },
      { name: 'Month', type: 'TEXT', part: 'heading-text' },
      { name: 'Calendar grid', type: 'SLOT', part: 'grid' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-calendar', bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size', 'shadow'], layout: { direction: 'VERTICAL' } },
      ...framedText('label', 'root', '.muxui-field-label'),
      ...calendarParts({ parent: 'root', scope: '.muxui-calendar' }),
    ],
    preview: ['state=empty', 'state=default', 'state=hovered', 'state=disabled'],
    notes: [
      'Every variant shows August 2026, whose grid has six weeks whether the week starts on Sunday or Monday, so the 42 cells the library draws all render. The measurement pins the locale, which decides where each date sits.',
      'The interactions target dates, not grid places: hover and focus the fixture\'s focused date (12 August), selected-hovered the selected date (14 August).',
      'React paints the selected date on a selection-paint span inside the transparent cell; each cell takes its fill from that paint when it holds one.',
      'The library\'s unavailable and today states are not planned: unavailable dates need a matcher function, which a JSON fixture cannot pass, and today depends on the clock, which measurement does not fix.',
      'The header buttons are frames, as the library draws them; their chevrons are Foundations helpers in the library and are not planned.',
    ],
  }],
};
