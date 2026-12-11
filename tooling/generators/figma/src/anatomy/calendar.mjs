import { framedText } from './shared/common.mjs';
import { CALENDAR_MONTH, calendarCell, calendarParts } from './shared/overlays.mjs';

const selected = { defaultValue: CALENDAR_MONTH.date };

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
    // Wednesday 12 August carries an interaction; Friday 14 August is the selected date.
    stateTarget: (variant) => calendarCell('.muxui-calendar', 3, variant.state === 'selected-hovered' ? 5 : 3),
    fixture: { label: 'Label', focusedValue: CALENDAR_MONTH.focused },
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
      'Every variant shows August 2026, whose Monday-first grid has six weeks, so the 42 cells the library draws all render.',
      'The library\'s unavailable and today states are not planned: unavailable dates need a matcher function, which a JSON fixture cannot pass, and today depends on the clock, which measurement does not fix.',
      'The header buttons are frames, as the library draws them; their chevrons are Foundations helpers in the library and are not planned.',
    ],
  }],
};
