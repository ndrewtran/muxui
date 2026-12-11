import { classFrame, classText } from './shared/scenarios.mjs';

const STATUSES = ['queued', 'running', 'completed', 'failed', 'cancelled'];
const isOpen = (variant) => variant.axes.view !== 'collapsed';
const hasItems = (variant) => isOpen(variant) && variant.axes.status !== 'empty';
const isEmpty = (variant) => isOpen(variant) && variant.axes.status === 'empty';
const showsDetails = (variant) => hasItems(variant) && variant.axes.view === 'details';
const withActions = (variant) => variant.state === 'with-actions';
// One task with details, so its row is a disclosure as in the library; its own status stays failed.
const item = (open) => ({ id: 'build', label: 'Build', status: 'failed', meta: 'main', time: '2m', details: 'Details', ...(open ? { defaultOpen: true } : {}) });
const trigger = '.muxui-activity__trigger';
const summary = '.muxui-activity__item-summary';
const action = (id, label) => ({ id, label, onAction: '$noop' });

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'activity',
  components: [{
    name: 'Activity',
    component: 'Activity',
    axes: [
      // The group status the caller sets, or no tasks at all. React has no default status (the group follows its tasks), so the record names the library's.
      { name: 'Status', values: { ...Object.fromEntries(STATUSES.map((status) => [status, { status }])), empty: { items: [] } }, default: 'failed' },
      // Open is React's default (defaultExpanded); details also opens the task's disclosure.
      { name: 'View', values: { collapsed: { defaultExpanded: false }, expanded: {}, details: { items: [item(true)] } }, default: 'expanded' },
    ],
    rest: 'idle',
    states: ['idle', ['trigger', 'hovered'], ['trigger', 'pressed'], ['trigger', 'focus-visible'], ['item', 'hovered'], ['item', 'focus-visible'], 'with-actions'],
    targets: { trigger, item: summary },
    scenarios: { 'with-actions': { actions: [action('retry', 'Retry'), action('cancel', 'Cancel')] } },
    stateTarget: '.muxui-activity',
    // The library's 22 variants: each status in each view at rest (an empty group only open), and the states on a failed, open group.
    exclude: (variant) => {
      const { status, view } = variant.axes;
      if (status === 'empty' && view !== 'expanded') return true;
      return variant.state !== 'idle' && (status !== 'failed' || view !== 'expanded');
    },
    fixture: { label: 'Deploy', items: [item(false)] },
    properties: [
      { name: 'Label', type: 'TEXT', part: 'label-text' },
      { name: 'Show count', type: 'BOOLEAN', part: 'count', default: true },
      { name: 'Items', type: 'SLOT', part: 'items' },
      { name: 'Group status', type: 'TEXT', part: 'status-text' },
      { name: 'Count', type: 'TEXT', part: 'count-text' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-activity', bind: ['size'], layout: { direction: 'VERTICAL', previewWidth: 560 } },
      classFrame('header', 'root', '.muxui-activity__header', { bind: ['gap'], align: 'CENTER' }),
      // The trigger is a ghost Button drawn as a frame, as the library draws it; its chevron is a Structural icon the generator does not plan.
      { ...classFrame('trigger', 'header', trigger, { bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size', 'shadow'], align: 'CENTER' }), name: 'muxui-button' },
      ...classText('label', 'trigger', `${trigger} > .muxui-activity__label`),
      ...classText('status', 'trigger', `${trigger} > .muxui-activity__status`, { when: (variant) => variant.axes.status !== 'empty' }),
      ...classText('count', 'trigger', `${trigger} > .muxui-activity__count`),
      classFrame('actions', 'header', '.muxui-activity__header > .muxui-activity__actions', { bind: ['gap'], align: 'CENTER', when: withActions }),
      ...[1, 2].flatMap((index) => {
        const at = `.muxui-activity__header > .muxui-activity__actions > .muxui-button:nth-child(${index})`;
        return [
          { ...classFrame(`action-${index}`, 'actions', at, { bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size', 'shadow'], align: 'CENTER', when: withActions }), name: 'muxui-button' },
          { id: `action-${index}-text`, parent: `action-${index}`, node: 'TEXT', selector: at, bind: ['text'], when: withActions },
        ];
      }),
      classFrame('items-host', 'root', '.muxui-activity > .muxui-activity__items-host', { direction: 'VERTICAL', when: isOpen }),
      classFrame('panel', 'items-host', '.muxui-activity > .muxui-activity__items-host > .muxui-activity__motion-panel', { direction: 'VERTICAL', when: isOpen }),
      classFrame('content', 'panel', '.muxui-activity > .muxui-activity__items-host > .muxui-activity__motion-panel > .muxui-activity__motion-content', { direction: 'VERTICAL', when: isOpen }),
      { ...classFrame('items', 'content', '.muxui-activity__items', { bind: ['gap'], direction: 'VERTICAL', when: isOpen }), name: 'Items' },
      classFrame('item', 'items', '.muxui-activity__item', { bind: ['fill', 'overlay', 'stroke', 'radius', 'size'], direction: 'VERTICAL', when: hasItems }),
      classFrame('details', 'item', '.muxui-activity__item-details', { direction: 'VERTICAL', when: hasItems }),
      classFrame('summary', 'details', summary, { bind: ['fill', 'overlay', 'radius', 'padding', 'gap'], direction: 'VERTICAL', when: hasItems }),
      // The mark's glyph is a Foundations helper in the library, which the generator does not plan.
      classFrame('mark', 'summary', `${summary} .muxui-activity__mark`, { bind: ['size'], align: 'CENTER', when: hasItems }),
      ...classText('item-label', 'summary', `${summary} .muxui-activity__item-label`, { when: hasItems }),
      classFrame('metadata', 'summary', `${summary} .muxui-activity__item-metadata`, { bind: ['gap'], align: 'CENTER', when: hasItems }),
      ...classText('meta', 'metadata', `${summary} .muxui-activity__meta`, { when: hasItems }),
      classFrame('status-time', 'metadata', `${summary} .muxui-activity__status-time`, { align: 'CENTER', when: hasItems }),
      ...classText('item-status', 'status-time', `${summary} .muxui-activity__status`, { when: hasItems }),
      ...classText('time', 'status-time', `${summary} .muxui-activity__time`, { when: hasItems }),
      classFrame('item-details', 'details', '.muxui-activity__item .muxui-activity__details', { bind: ['fill', 'radius', 'padding', 'gap'], direction: 'VERTICAL', when: showsDetails }),
      ...classText('item-details-content', 'item-details', '.muxui-activity__item .muxui-activity__details-content', { when: showsDetails }),
      ...classText('empty', 'items', '.muxui-activity__empty', { when: isEmpty }),
    ],
    preview: ['status=failed,view=expanded,state=idle', 'status=running,view=collapsed,state=idle', 'status=completed,view=details,state=idle', 'status=failed,view=expanded,state=with-actions'],
    notes: [
      'Status is the group status the caller sets; React has none by default (the group follows its tasks), so the record names the library\'s failed. Empty renders no tasks. The one task keeps its own failed status.',
      'View is closed, open (React\'s default) or open with the task\'s details shown.',
      'The trigger and action buttons are drawn as frames, as the library draws them. The group chevron is the library\'s Structural icon, and the task\'s mark and chevron are Foundations helpers; the generator plans neither.',
      'The open and close motion is drawn at rest.',
      'Activity fills its container; the component takes the library\'s 560px preview width.',
    ],
  }],
};
