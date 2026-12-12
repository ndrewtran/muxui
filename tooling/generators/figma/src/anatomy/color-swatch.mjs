/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'color-swatch',
  components: [{
    name: 'ColorSwatch',
    component: 'ColorSwatch',
    axes: [
      { prop: 'shape', values: ['square', 'circle'] },
      { name: 'Appearance', values: { single: {}, 'two-tone': { secondaryColor: '#f2b33d' }, translucent: { color: '#4967d880' } } },
    ],
    fixture: { color: '#4967d8' },
    parts: [{ id: 'root', node: 'FRAME', selector: '.muxui-color-swatch', bind: ['fill', 'overlay', 'stroke', 'radius', 'size'] }],
    preview: ['shape=square,appearance=single', 'shape=circle,appearance=single', 'shape=square,appearance=two-tone', 'shape=square,appearance=translucent'],
    notes: ['The swatch colour is the caller\'s, a literal fill; a two-tone swatch draws its two colours as a diagonal gradient.'],
  }],
};
