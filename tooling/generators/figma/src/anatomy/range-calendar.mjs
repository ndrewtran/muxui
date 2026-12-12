import { framedText } from './shared/common.mjs';
import { CALENDAR_MONTH, calendarCell, calendarParts } from './shared/overlays.mjs';

const selected = { defaultValue: CALENDAR_MONTH.range };

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'range-calendar',
  components: [{
    name: 'RangeCalendar',
    component: 'RangeCalendar',
    axes: [],
    // The library's default variant shows no selected range.
    rest: 'empty',
    states: ['empty', 'default', 'hovered', 'focus-visible', 'disabled', 'limited', ['selected', 'hovered']],
    semantics: { selected, disabled: { disabled: true } },
    scenarios: { default: selected, limited: { minValue: '2026-08-05', maxValue: '2026-08-25' } },
    // Wednesday 19 August carries an interaction; Wednesday 12 August sits inside the selected range.
    stateTarget: (variant) => calendarCell('.muxui-range-calendar', variant.state === 'selected-hovered' ? 3 : 4, 3),
    fixture: { label: 'Label', focusedValue: CALENDAR_MONTH.focused },
    properties: [
      { name: 'Show label', type: 'BOOLEAN', part: 'label', default: true },
      { name: 'Label', type: 'TEXT', part: 'label-text' },
      { name: 'Month', type: 'TEXT', part: 'heading-text' },
      { name: 'Calendar grid', type: 'SLOT', part: 'grid' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-range-calendar', bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size', 'shadow'], layout: { direction: 'VERTICAL' } },
      ...framedText('label', 'root', '.muxui-field-label'),
      ...calendarParts({ parent: 'root', scope: '.muxui-range-calendar', range: true }),
    ],
    preview: ['state=empty', 'state=default', 'state=hovered', 'state=selected-hovered'],
    notes: [
      'Every variant shows August 2026, whose Monday-first grid has six weeks, so the 42 cells the library draws all render.',
      'Selected-hovered hovers a cell inside the selected range, which takes the selected hover fill.',
      'The library\'s unavailable and today states are not planned: unavailable dates need a matcher function, which a JSON fixture cannot pass, and today depends on the clock, which measurement does not fix.',
      'The selection bands behind the grid paint only while a range is selected and are not drawn.',
    ],
  }],
};
