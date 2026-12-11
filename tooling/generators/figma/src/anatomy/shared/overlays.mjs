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
 * absolutely, so the area centres it.
 */
export function colorAreaParts(id, parent, name) {
  return [
    { id, parent, name, node: 'FRAME', selector: '.muxui-color-area', bind: ['fill', 'overlay', 'radius', 'size'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' } },
    { id: `${id}-thumb`, parent: id, name: 'muxui-color-area__thumb', node: 'FRAME', selector: '.muxui-color-area__thumb', bind: ['fill', 'stroke', 'radius', 'size', 'shadow'] },
  ];
}

/**
 * An icon button drawn as frames, as the library draws a close or dismiss
 * button: `muxui-button` > `muxui-button__label` > `muxui-icon-button__icon`.
 * Its glyph is a Foundations helper in the library, which records do not plan.
 */
export function iconButtonFrames(id, parent, selector, { when } = {}) {
  const gate = when ? { when } : {};
  return [
    {
      id, parent, name: 'muxui-button', node: 'FRAME', selector,
      bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size', 'shadow'],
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
 * The month every calendar fixture shows: August 2026 starts on a Saturday,
 * so a Monday-first grid has the six weeks the library draws (42 cells).
 */
export const CALENDAR_MONTH = Object.freeze({ focused: '2026-08-15', date: '2026-08-14', range: Object.freeze({ start: '2026-08-10', end: '2026-08-14' }) });

/**
 * A calendar's header and grid inside `scope` (the calendar's selector), as
 * the library draws them: the header's previous and next buttons around the
 * month heading, then `muxui-calendar__height-motion` (inside
 * `muxui-range-calendar__selection-motion` for a range) holding the "Calendar
 * grid" slot: the weekday row, then six weeks of seven cells. A Calendar
 * cell holds its date in a `muxui-calendar__date` span; a RangeCalendar
 * cell holds the text itself. Part ids start with `prefix`.
 */
export function calendarParts({ prefix = '', parent, scope, range = false, when }) {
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
      parts.push(
        frame(`gridcell-${key}`, id(`week-${week}`), 'gridcell', at(`.muxui-calendar__grid-body tr:nth-child(${week}) td:nth-child(${day})`)),
        frame(`cell-${key}`, id(`gridcell-${key}`), cellClass, cell, ['fill', 'overlay', 'stroke', 'radius', 'size', 'shadow'], { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' }),
      );
      if (range) parts.push(text(`date-${key}`, id(`cell-${key}`), cell));
      else parts.push(frame(`date-${key}`, id(`cell-${key}`), 'muxui-calendar__date', `${cell} > .muxui-calendar__date`), text(`date-${key}-text`, id(`date-${key}`), `${cell} > .muxui-calendar__date`));
    }
  }
  return parts;
}

/** A calendar cell's selector in the fixture month, by week and weekday (both from 1). */
export const calendarCell = (scope, week, day) => `${scope} .muxui-calendar__grid-body tr:nth-child(${week}) td:nth-child(${day}) [role='button']`;
