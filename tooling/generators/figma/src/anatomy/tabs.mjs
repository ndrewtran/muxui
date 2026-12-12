const isFilled = (variant) => variant.axes.variant !== 'underline';
const isSelected = (variant) => variant.axes.selected === 'true';
const isOverflow = (variant) => variant.axes.kind === 'overflow';
const byOrientation = (variant) => (variant.axes.orientation === 'vertical' ? 'VERTICAL' : 'HORIZONTAL');

const SECTIONS = ['Overview', 'Details', 'Activity', 'Members', 'Settings'];
const item = (label) => ({ id: label.toLowerCase(), label, panel: `${label} panel` });
const sections = SECTIONS.map(item);
// Enough tabs to overflow the rail, so React shows its scroll arrows.
const overflowing = [...SECTIONS, 'History', 'Files', 'Billing', 'Usage', 'Access', 'Audit', 'Webhooks'].map(item);
// A vertical rail overflows only within a set height.
const orientation = { name: 'Orientation', values: { horizontal: {}, vertical: { orientation: 'vertical', style: { blockSize: '240px' } } } };

/** The scroll arrow at `edge` (before or after): React names the horizontal ones left and right. */
const edgeSelector = (edge) => (variant) => {
  const side = variant.axes.orientation === 'vertical' ? edge : { before: 'left', after: 'right' }[edge];
  return `.muxui-tabs__motion-edge--${side}`;
};

/** An overflow arrow in its host frame, as the library draws each end of the rail. */
const overflowArrow = (edge, name) => [
  { id: `overflow-${edge}-host`, parent: 'rail', name: `${name} host`, node: 'FRAME', selector: edgeSelector(edge), bind: [], layout: { direction: 'HORIZONTAL' }, when: isOverflow },
  {
    id: `overflow-${edge}`, parent: `overflow-${edge}-host`, name, node: 'INSTANCE', of: 'tabs/.Tabs overflow arrow', selector: edgeSelector(edge), bind: [],
    values: (variant) => ({ Orientation: variant.axes.orientation, Size: variant.axes.size, Edge: edge }),
    when: isOverflow,
  },
];

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'tabs',
  components: [
    {
      name: 'Tab',
      component: 'Tabs',
      axes: [{ prop: 'variant', name: 'Appearance', values: ['underline', 'pill', 'segment'] }, 'orientation', { prop: 'size', values: ['sm', 'md', 'lg'] }, { name: 'Selected', values: { false: {}, true: { defaultValue: 'b' } } }],
      rest: 'default',
      states: ['default', 'hovered', 'pressed', 'focus-visible', 'disabled'],
      statePosition: 3,
      semantics: { disabled: { disabled: true } },
      // The second tab is drawn; Selected selects it instead of the first.
      stateTarget: '.muxui-tabs__tab[data-key="b"]',
      fixture: { 'aria-label': 'Sections', items: [{ id: 'a', label: 'Tab', panel: 'Panel' }, { id: 'b', label: 'Label', panel: 'Panel' }] },
      properties: [{ name: 'Label', type: 'TEXT', part: 'label-text' }],
      parts: [
        {
          id: 'root',
          node: 'FRAME',
          selector: '.muxui-tabs__tab[data-key="b"]',
          bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size', 'shadow'],
          layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER', centerInMinHeight: true },
        },
        {
          id: 'indicator-shape',
          parent: 'root',
          name: 'Indicator',
          node: 'FRAME',
          selector: '.muxui-tabs__motion-underline',
          bind: ['fill', 'radius', 'shadow'],
          layout: { placement: 'fill' },
          when: (variant) => isSelected(variant) && isFilled(variant),
        },
        { id: 'label', parent: 'root', name: 'Label', node: 'FRAME', selector: '.muxui-tabs__tab[data-key="b"] .muxui-tabs__tab-label', bind: [], layout: { direction: 'HORIZONTAL' } },
        {
          id: 'label-text',
          parent: 'label',
          node: 'TEXT',
          selector: '.muxui-tabs__tab[data-key="b"] .muxui-tabs__tab-label',
          bind: ['text'],
          // A filled rail paints the selected label through an animated foreground copy of every label.
          measureFrom: (variant) => (isSelected(variant) && isFilled(variant) ? { color: '.muxui-tabs__motion-foreground .muxui-tabs__motion-label:nth-child(2)' } : {}),
        },
        {
          id: 'indicator-bar',
          parent: 'root',
          name: 'Indicator',
          node: 'FRAME',
          selector: '.muxui-tabs__motion-underline',
          bind: ['fill', 'radius', 'size'],
          layout: { placement: 'bottom-bar', ignore: { width: 'The motion runtime sizes the underline to the label; Figma stretches it across the tab.' } },
          when: (variant) => isSelected(variant) && !isFilled(variant),
        },
      ],
      preview: [
        'variant=underline,orientation=horizontal,size=md,state=default,selected=false',
        'variant=underline,orientation=horizontal,size=md,state=default,selected=true',
        'variant=underline,orientation=horizontal,size=md,state=hovered,selected=false',
        'variant=underline,orientation=horizontal,size=md,state=focus-visible,selected=false',
        'variant=pill,orientation=horizontal,size=md,state=default,selected=true',
        'variant=segment,orientation=horizontal,size=md,state=default,selected=true',
        'variant=underline,orientation=vertical,size=md,state=default,selected=true',
        'variant=underline,orientation=horizontal,size=md,state=disabled,selected=false',
      ],
      notes: [
        'One tab of a Tabs rail; Appearance is the rail\'s variant (the overflow rail draws pill tabs).',
        'A selected tab holds the moving indicator: a bottom bar for underline, a filled shape behind the label otherwise.',
        'Disabled disables the whole tab list, as the component prop does.',
      ],
    },
    {
      name: 'Tabs',
      component: 'Tabs',
      axes: [
        {
          name: 'Kind',
          values: {
            underline: { variant: 'underline' },
            pill: { variant: 'pill' },
            overflow: { variant: 'overflow', items: overflowing },
            segment: { variant: 'segment' },
          },
        },
        orientation,
        'size',
      ],
      fixture: { 'aria-label': 'Sections', items: sections },
      properties: [
        { name: 'Show overflow before', type: 'BOOLEAN', part: 'overflow-before', default: true },
        { name: 'Show overflow after', type: 'BOOLEAN', part: 'overflow-after', default: true },
        { name: 'Tabs', type: 'SLOT', part: 'tabs', preferred: ['tabs/Tab'] },
        { name: 'Panel', type: 'SLOT', part: 'panel' },
      ],
      parts: [
        { id: 'root', node: 'FRAME', selector: '.muxui-tabs', bind: ['gap', 'size'], layout: { direction: 'VERTICAL', previewWidth: 560 } },
        { id: 'rail', parent: 'root', name: 'Rail', node: 'FRAME', selector: '.muxui-tabs__motion', bind: ['fill', 'stroke', 'radius', 'padding'], layout: { direction: byOrientation } },
        ...overflowArrow('before', 'Overflow before'),
        {
          id: 'viewport', parent: 'rail', name: 'Viewport', node: 'FRAME', bind: [], layout: { direction: byOrientation },
          selector: (variant) => (isOverflow(variant) ? '.muxui-tabs__motion-overflow-viewport' : '.muxui-tabs__list'),
        },
        // The tab list is the Tabs slot; its default content is the five tabs, each a Tab instance named after its label.
        { id: 'tabs', parent: 'viewport', name: 'Tabs', node: 'FRAME', selector: '.muxui-tabs__list', bind: ['fill', 'stroke', 'radius', 'padding', 'gap'], layout: { direction: byOrientation } },
        ...SECTIONS.map((label, index) => ({
          id: `tab-${index + 1}`,
          parent: 'tabs',
          name: `Tab / ${label}`,
          node: 'INSTANCE',
          of: 'tabs/Tab',
          selector: `.muxui-tabs__tab:nth-child(${index + 1})`,
          bind: [],
          values: (variant) => ({
            Appearance: isOverflow(variant) ? 'pill' : variant.axes.kind,
            Orientation: variant.axes.orientation,
            Size: variant.axes.size,
            Selected: String(index === 0),
          }),
        })),
        ...overflowArrow('after', 'Overflow after'),
        { id: 'panel', parent: 'root', name: 'Panel', node: 'FRAME', selector: '.muxui-tabs__panel', bind: ['padding'], layout: { direction: 'VERTICAL' } },
        { id: 'panel-text', parent: 'panel', node: 'TEXT', selector: '.muxui-tabs__panel', bind: ['text'] },
      ],
      preview: [
        'kind=underline,orientation=horizontal,size=md',
        'kind=pill,orientation=horizontal,size=md',
        'kind=overflow,orientation=horizontal,size=md',
        'kind=segment,orientation=horizontal,size=md',
        'kind=underline,orientation=vertical,size=md',
      ],
      notes: [
        'The rail holds the tab list as the Tabs slot, whose default content is five Tab instances, and the selected tab\'s panel is the Panel slot.',
        'React shows the scroll arrows only on an overflow rail whose tabs overflow it, so the overflow Kind renders more tabs and the other kinds draw no arrows.',
        'A vertical rail takes a 240px height, so its overflow can show.',
        'The root fills its container in CSS; the component takes the library\'s 560px preview width.',
      ],
    },
    {
      name: '.Tabs overflow arrow',
      component: 'Tabs',
      axes: [orientation, { prop: 'size', values: ['sm', 'md', 'lg'] }, { name: 'Edge', values: { before: {}, after: {} } }],
      // A narrow overflow rail, so both arrows show.
      fixture: { 'aria-label': 'Sections', variant: 'overflow', items: overflowing, style: { inlineSize: '240px' } },
      parts: [
        {
          id: 'root', node: 'FRAME', bind: ['fill', 'overlay', 'stroke', 'radius', 'size', 'shadow'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' },
          selector: (variant) => edgeSelector(variant.axes.edge)(variant),
        },
      ],
      preview: ['orientation=horizontal,size=md,edge=before', 'orientation=horizontal,size=md,edge=after', 'orientation=vertical,size=md,edge=before'],
      notes: [
        'One scroll arrow of an overflow rail: a round icon button at either end. Its chevron is a Foundations helper in the library, which the generator does not plan.',
      ],
    },
  ],
};
