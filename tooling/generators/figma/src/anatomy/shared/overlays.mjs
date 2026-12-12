/*
 * Helpers the overlays group's records share: texts in frames the library
 * names after a class other than their selector, and the colour thumb.
 */

/** A text in a frame named `name`, for a part whose selector needs more than its class. */
export function namedText(id, parent, selector, name, { when } = {}) {
  const gate = when ? { when } : {};
  return [
    { id, parent, name, node: 'FRAME', selector, bind: [], layout: { direction: 'HORIZONTAL' }, ...gate },
    { id: `${id}-text`, parent: id, node: 'TEXT', selector, bind: ['text'], ...gate },
  ];
}

/** The colour states the library draws on ColorArea, ColorWheel and ColorPicker: rest `default`. */
export const COLOR_STATES = Object.freeze(['default', 'focus-visible', 'disabled']);

/**
 * The library's sample colour: its hue at full saturation and brightness
 * (#0036ff) paints the area and the wheel's thumb.
 */
export const SAMPLE_COLOR = '#4967d8';

/**
 * ColorArea's area and thumb, the thumb drawn as a frame named after its
 * class. CSS places the thumb at the value; the spec cannot place a child
 * absolutely, so the area centres it. React Aria paints the area's
 * saturation and brightness gradients inline from the value, which the spec
 * cannot draw, so the area binds its hue fill only.
 */
export function colorAreaParts(id, parent, name) {
  return [
    { id, parent, name, node: 'FRAME', selector: '.muxui-color-area', bind: ['fill', 'radius', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' } },
    { id: `${id}-thumb`, parent: id, name: 'muxui-color-area__thumb', node: 'FRAME', selector: '.muxui-color-area__thumb', bind: ['fill', 'stroke', 'radius', 'size', 'shadow'] },
  ];
}

/**
 * An icon button drawn as frames, as the library draws a close or dismiss
 * button: `muxui-button` > `muxui-button__label` > `muxui-icon-button__icon`.
 * Its glyph is a Foundations helper in the library, which records do not plan.
 * `stroke: false` leaves a border the spec cannot draw unbound: one whose
 * sides take different colours.
 */
export function iconButtonFrames(id, parent, selector, { when, stroke = true } = {}) {
  const gate = when ? { when } : {};
  return [
    {
      id, parent, name: 'muxui-button', node: 'FRAME', selector,
      bind: ['fill', 'overlay', ...(stroke ? ['stroke'] : []), 'radius', 'padding', 'gap', 'size', 'shadow'],
      layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' }, ...gate,
    },
    { id: `${id}-label`, parent: id, name: 'muxui-button__label', node: 'FRAME', selector: `${selector} .muxui-button__label`, bind: ['gap', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' }, ...gate },
    { id: `${id}-icon`, parent: `${id}-label`, name: 'muxui-icon-button__icon', node: 'FRAME', selector: `${selector} .muxui-icon-button__icon`, bind: ['size'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' }, ...gate },
  ];
}

/** A Button instance in an action row, in the Icon colour mode the library sets on it. */
export function actionButton(id, parent, selector, iconColour) {
  return { id, parent, name: 'muxui-button', node: 'INSTANCE', of: 'button/Button', selector, bind: [], modes: [{ collection: 'Icon colour', mode: iconColour }] };
}

/**
 * The month every calendar fixture shows: August 2026 starts on a Saturday
 * and ends on a Monday, so its grid has the six weeks the library draws (42
 * cells) whether the week starts on Sunday or Monday. Grid parts follow
 * position; which date sits where depends on the locale the measurement
 * pins, so records target a date's cell by its attributes, never its place.
 */
export const CALENDAR_MONTH = Object.freeze({ focused: '2026-08-15', date: '2026-08-14', range: Object.freeze({ start: '2026-08-10', end: '2026-08-14' }) });

/**
 * A calendar's header and grid inside `scope` (the calendar's selector), as
 * the library draws them: the header's previous and next buttons around the
 * month heading, then `muxui-calendar__height-motion` (inside
 * `muxui-range-calendar__selection-motion` for a range) holding the "Calendar
 * grid" slot: the weekday row, then six weeks of seven cells. A standalone
 * Calendar's cell holds its date in a `muxui-calendar__date` span
 * (`dateSpan`) beside the selected date's `muxui-calendar__selection-paint`,
 * which paints the selection while the cell stays transparent, so a cell
 * takes its fill from the paint when it has one. A RangeCalendar's cell, and
 * a popover calendar's, holds the text itself and paints its own selection.
 * Part ids start with `prefix`.
 */
export function calendarParts({ prefix = '', parent, scope, range = false, dateSpan = !range, when }) {
  const gate = when ? { when } : {};
  const id = (name) => `${prefix}${name}`;
  const at = (selector) => `${scope} ${selector}`;
  const frame = (name, parentId, partName, selector, bind = [], layout = { direction: 'HORIZONTAL' }) => ({ id: id(name), parent: parentId, name: partName, node: 'FRAME', selector, bind, layout, ...gate });
  const text = (name, parentId, selector) => ({ id: id(name), parent: parentId, node: 'TEXT', selector, bind: ['text'], ...gate });
  const parts = [
    frame('header', parent, 'muxui-calendar__header', at('.muxui-calendar__header'), ['gap', 'size'], { direction: 'HORIZONTAL', align: 'CENTER', justify: 'SPACE_BETWEEN' }),
    ...iconButtonFrames(id('previous'), id('header'), at('.muxui-calendar__previous'), { when }),
    frame('heading', id('header'), 'muxui-calendar__heading', at('.muxui-calendar__heading')),
    text('heading-text', id('heading'), at('.muxui-calendar__heading')),
    ...iconButtonFrames(id('next'), id('header'), at('.muxui-calendar__next'), { when }),
  ];
  let motion = parent;
  if (range) {
    parts.push(frame('selection-motion', parent, 'muxui-range-calendar__selection-motion', at('.muxui-range-calendar__selection-motion'), [], { direction: 'VERTICAL' }));
    motion = id('selection-motion');
  }
  parts.push(
    frame('height-motion', motion, 'muxui-calendar__height-motion', at('.muxui-calendar__height-motion'), [], { direction: 'VERTICAL' }),
    frame('grid', id('height-motion'), 'Calendar grid', at('.muxui-calendar__grid'), ['size'], { direction: 'VERTICAL' }),
    frame('grid-header', id('grid'), 'muxui-calendar__grid-header', at('.muxui-calendar__grid-header'), [], { direction: 'VERTICAL' }),
    frame('weekdays', id('grid-header'), 'tr', at('.muxui-calendar__grid-header tr')),
  );
  for (let day = 1; day <= 7; day += 1) {
    const selector = at(`.muxui-calendar__grid-header th:nth-child(${day})`);
    parts.push(frame(`weekday-${day}`, id('weekdays'), 'muxui-calendar__header-cell', selector, ['padding', 'size'], { direction: 'HORIZONTAL', justify: 'CENTER' }), text(`weekday-${day}-text`, id(`weekday-${day}`), selector));
  }
  parts.push(frame('grid-body', id('grid'), 'muxui-calendar__grid-body', at('.muxui-calendar__grid-body'), [], { direction: 'VERTICAL' }));
  const cellClass = range ? 'muxui-range-calendar__cell' : 'muxui-calendar__cell';
  for (let week = 1; week <= 6; week += 1) {
    parts.push(frame(`week-${week}`, id('grid-body'), 'tr', at(`.muxui-calendar__grid-body tr:nth-child(${week})`)));
    for (let day = 1; day <= 7; day += 1) {
      const cell = at(`.muxui-calendar__grid-body tr:nth-child(${week}) td:nth-child(${day}) .${cellClass}`);
      const key = `${week}-${day}`;
      const cellPart = frame(`cell-${key}`, id(`gridcell-${key}`), cellClass, cell, ['fill', 'overlay', 'stroke', 'radius', 'size', 'shadow'], { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' });
      if (dateSpan) {
        // The selected cell's paint, else the cell itself: whichever cell holds the selection, wherever the locale puts it.
        const paint = `${cell} > .muxui-calendar__selection > .muxui-calendar__selection-paint, ${cell}:not(:has(> .muxui-calendar__selection))`;
        cellPart.measureFrom = () => ({ 'background-color': paint, 'background-image': paint });
      }
      parts.push(frame(`gridcell-${key}`, id(`week-${week}`), 'gridcell', at(`.muxui-calendar__grid-body tr:nth-child(${week}) td:nth-child(${day})`)), cellPart);
      if (!dateSpan) parts.push(text(`date-${key}`, id(`cell-${key}`), cell));
      else parts.push(frame(`date-${key}`, id(`cell-${key}`), 'muxui-calendar__date', `${cell} > .muxui-calendar__date`), text(`date-${key}-text`, id(`date-${key}`), `${cell} > .muxui-calendar__date`));
    }
  }
  return parts;
}

/** A RangeCalendar cell by its ISO date, which React sets as `data-muxui-date` on range cells only. */
export const rangeCalendarCell = (scope, date) => `${scope} .muxui-range-calendar__cell[data-muxui-date='${date}']`;

const isOpen = (variant) => variant.state?.includes('open') ?? false;
const isInvalid = (variant) => variant.state?.startsWith('invalid') ?? false;

/** The date segments of one date input: day, separator, month, separator, year, each a frame holding its text. */
function dateSegments(prefix, parent, input) {
  return [1, 2, 3, 4, 5].flatMap((index) => {
    const selector = `${input} > .muxui-date-segment:nth-child(${index})`;
    return [
      { id: `${prefix}-${index}`, parent, name: 'muxui-date-segment', node: 'FRAME', selector, bind: ['fill', 'radius', 'padding'], layout: { direction: 'HORIZONTAL' } },
      { id: `${prefix}-${index}-text`, parent: `${prefix}-${index}`, node: 'TEXT', selector, bind: ['text'] },
    ];
  });
}

/**
 * DatePicker or DateRangePicker (`range`), as the library draws them: a
 * field of a label, the Input slot (the control's date inputs, trigger and
 * Focus outline), the description and, while invalid, the error; an open
 * variant adds the popover's calendar below. React's rest state shows the
 * placeholder, which the library calls `empty`; `default` and the open
 * states take a date in the calendar fixture month, so the popover always
 * shows a six-week month.
 */
export function datePicker({ name, block, range = false }) {
  const control = `.${block}__control`;
  const value = { defaultValue: range ? CALENDAR_MONTH.range : CALENDAR_MONTH.date };
  // Both popovers hold a calendar of Calendar's class; a range's cells are RangeCalendar's.
  const calendar = `.${block}__popover .muxui-calendar`;
  const input = (slot) => `${control} > .muxui-date-input${range ? `.${block}__${slot}` : ''}`;
  return {
    name,
    component: name,
    // An open variant's popover renders in a portal outside the fixture.
    portal: true,
    axes: [{ prop: 'size', values: ['sm', 'md', 'lg'] }],
    rest: 'empty',
    states: ['empty', 'default', 'hovered', 'focus-visible', 'disabled', 'read-only', 'invalid', 'open', ['open', 'focus-visible'], ['invalid', 'focus-visible'], ['invalid', 'open']],
    semantics: { disabled: { disabled: true }, 'read-only': { readOnly: true }, invalid: { invalid: true, errorMessage: 'Error' }, open: { defaultOpen: true, ...value } },
    scenarios: { default: value },
    // Hover lands on the control; focus on the first date segment, since CSS draws the control's focus with :focus-within.
    stateTarget: (variant) => (variant.state?.endsWith('focus-visible') ? `${input('start')} > .muxui-date-segment:nth-child(1)` : control),
    fixture: { label: 'Label', description: 'Description' },
    properties: [
      { name: 'Show label', type: 'BOOLEAN', part: 'label', default: true },
      { name: 'Label', type: 'TEXT', part: 'label-text' },
      { name: 'Input', type: 'SLOT', part: 'input' },
      { name: 'Show description', type: 'BOOLEAN', part: 'description', default: true },
      { name: 'Description content', type: 'SLOT', part: 'description' },
      { name: 'Show error', type: 'BOOLEAN', part: 'error', default: true },
      { name: 'Error content', type: 'SLOT', part: 'error' },
      { name: 'Month heading', type: 'TEXT', part: 'calendar-heading-text' },
      { name: 'Calendar grid', type: 'SLOT', part: 'calendar-grid' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: `.${block}`, bind: ['gap', 'size'], layout: { direction: 'VERTICAL' } },
      ...namedText('label', 'root', `.${block} > .muxui-field-label`, 'muxui-field-label'),
      { id: 'input', parent: 'root', name: 'Input', node: 'FRAME', selector: control, bind: ['fill', 'overlay', 'radius', 'padding', 'size', 'shadow'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      { id: 'start', parent: 'input', name: 'muxui-date-input', node: 'FRAME', selector: input('start'), bind: ['padding', 'gap', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
      ...dateSegments('start-segment', 'start', input('start')),
      ...(range ? [
        ...namedText('separator', 'input', `${control} > .${block}__separator`, `${block}__separator`),
        { id: 'end', parent: 'input', name: 'muxui-date-input', node: 'FRAME', selector: input('end'), bind: ['padding', 'gap', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER' } },
        ...dateSegments('end-segment', 'end', input('end')),
      ] : []),
      // The trigger's border is its inline-start side alone, in the field border colour.
      ...iconButtonFrames('trigger', 'input', `${control} .muxui-date-trigger`, { stroke: false }),
      { id: 'focus-outline', parent: 'input', name: 'Focus outline', node: 'FRAME', selector: control, bind: ['stroke', 'radius'], layout: { placement: 'fill' } },
      { id: 'description', parent: 'root', name: 'Description content', node: 'FRAME', selector: `.${block} > .muxui-field-description`, bind: [], layout: { direction: 'HORIZONTAL' } },
      { id: 'description-text', parent: 'description', node: 'TEXT', selector: `.${block} > .muxui-field-description`, bind: ['text'] },
      { id: 'error', parent: 'root', name: 'Error content', node: 'FRAME', selector: `.${block} > .muxui-field-error`, bind: [], layout: { direction: 'HORIZONTAL' }, when: isInvalid },
      { id: 'error-text', parent: 'error', node: 'TEXT', selector: `.${block} > .muxui-field-error`, bind: ['text'], when: isInvalid },
      { id: 'popover', parent: 'root', name: 'muxui-date-popover', node: 'FRAME', selector: `.${block}__popover`, bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'size', 'shadow'], layout: { direction: 'VERTICAL' }, when: isOpen },
      { id: 'calendar', parent: 'popover', name: 'muxui-calendar', node: 'FRAME', selector: calendar, bind: ['fill', 'padding', 'gap'], layout: { direction: 'VERTICAL' }, when: isOpen },
      ...calendarParts({ prefix: 'calendar-', parent: 'calendar', scope: calendar, range, dateSpan: false, when: isOpen }),
    ],
    preview: ['size=md,state=empty', 'size=md,state=default', 'size=md,state=focus-visible', 'size=md,state=invalid', 'size=md,state=open'],
    notes: [
      'React\'s rest state shows the placeholder, which the library calls empty; default and the open states take a date in August 2026, so the popover shows a six-week month.',
      'The control draws its border with an outline; the record draws it as a Focus outline frame over the Input slot, as the library does.',
      'Focus-visible lands on the first date segment: CSS draws the control\'s focus with :focus-within, which measurement does not force.',
      'An open variant draws the popover\'s calendar below the field; its header buttons\' chevrons and the trigger\'s glyph are Foundations helpers in the library and are not planned.',
      'The trigger\'s border is its inline-start side alone, which the spec cannot draw (one stroke colour per frame), so it is left unbound.',
    ],
  };
}
