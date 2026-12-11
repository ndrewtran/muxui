import { iconButtonFrames, namedText } from './shared/overlays.mjs';

const POSITIONS = ['first', 'middle', 'last'];
const atPosition = (position) => (variant) => variant.axes.position === position;

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'lightbox',
  components: [{
    name: 'Lightbox',
    component: 'Lightbox',
    // Open on mount; the popup renders in a portal outside the fixture.
    portal: true,
    axes: [
      { name: 'Position', values: Object.fromEntries(POSITIONS.map((position) => [position, { defaultSelectedKey: position }])) },
      { name: 'Loop', values: { false: { loop: false }, true: { loop: true } } },
    ],
    fixture: {
      items: POSITIONS.map((key) => ({ key, label: `${key[0].toUpperCase()}${key.slice(1)} caption` })),
      defaultOpen: true,
      children: [
        { $h: 'LightboxTrigger', itemKey: 'first', children: 'Open' },
        {
          $h: 'LightboxBackdrop',
          // Without renderContent, the content renders its children: the Media slot's paragraph.
          children: { $h: 'LightboxPopup', children: [{ $h: 'LightboxContent', children: { $h: 'p', children: 'Media' } }, { $h: 'LightboxCaption' }, { $h: 'LightboxPrevious' }, { $h: 'LightboxNext' }, { $h: 'LightboxClose' }] },
        },
      ],
    },
    properties: [
      { name: 'Show caption', type: 'BOOLEAN', part: 'caption', default: true },
      { name: 'Show previous', type: 'BOOLEAN', part: 'previous', default: true },
      { name: 'Show next', type: 'BOOLEAN', part: 'next', default: true },
      { name: 'Media', type: 'SLOT', part: 'media' },
      // The caption names the item at the variant's position.
      { name: 'First caption', type: 'TEXT', part: 'caption-first' },
      { name: 'Middle caption', type: 'TEXT', part: 'caption-middle' },
      { name: 'Last caption', type: 'TEXT', part: 'caption-last' },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-lightbox__popup', bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'gap', 'size', 'shadow'], layout: { direction: 'VERTICAL' } },
      { id: 'media', parent: 'root', name: 'Media', node: 'FRAME', selector: '.muxui-lightbox__content', bind: ['padding'], layout: { direction: 'VERTICAL', align: 'CENTER' } },
      { id: 'layer', parent: 'media', name: 'muxui-lightbox__content-layer', node: 'FRAME', selector: '.muxui-lightbox__content-layer--current', bind: [], layout: { direction: 'VERTICAL' } },
      ...namedText('paragraph', 'layer', '.muxui-lightbox__content-layer--current > p', 'p'),
      { id: 'caption', parent: 'root', name: 'muxui-lightbox__caption', node: 'FRAME', selector: '.muxui-lightbox__caption', bind: ['padding'], layout: { direction: 'HORIZONTAL', justify: 'CENTER' } },
      ...POSITIONS.map((position) => ({ id: `caption-${position}`, parent: 'caption', node: 'TEXT', selector: '.muxui-lightbox__caption', bind: ['text'], when: atPosition(position) })),
      ...iconButtonFrames('previous', 'root', '.muxui-lightbox__previous'),
      ...iconButtonFrames('next', 'root', '.muxui-lightbox__next'),
      ...iconButtonFrames('close', 'root', '.muxui-lightbox__close'),
    ],
    preview: ['position=first,loop=false', 'position=middle,loop=false', 'position=last,loop=true'],
    notes: [
      'The popup only: the backdrop and trigger are not part of the library component. The fixture opens the Lightbox on mount at the variant\'s position.',
      'The Media slot holds a paragraph, which LightboxContent renders from its children without renderContent.',
      'The caption names the selected item: First, Middle or Last caption by position.',
      'CSS places the previous, next and close buttons absolutely over the popup; the record draws them after the caption in the popup\'s auto layout. Their glyphs are Foundations helpers in the library and are not planned.',
    ],
  }],
};
