const animated = (variant) => variant.axes.appearance === 'animated';

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'color-mode-toggle',
  components: [{
    name: 'ColorModeToggle',
    component: 'ColorModeToggle',
    axes: [
      { name: 'Mode', values: { light: { mode: 'light' }, dark: { mode: 'dark' } } },
      { prop: 'size', values: ['md', 'sm', 'lg'] },
      { prop: 'appearance', values: ['animated', 'icon'] },
    ],
    rest: 'default',
    states: ['default', 'focus-visible', 'disabled'],
    // The library lists State after Mode.
    statePosition: 1,
    semantics: { disabled: { disabled: true } },
    stateTarget: '.muxui-color-mode-toggle',
    // Not persisted: a persisted toggle writes its mode to the document root, which measurement sets per mode.
    fixture: { persist: false, onModeChange: '$noop' },
    parts: [
      // The library's toggle has no auto layout; its size comes from the bound control size.
      { id: 'root', node: 'FRAME', selector: '.muxui-color-mode-toggle', bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'size', 'shadow'] },
      { id: 'glyph', parent: 'root', name: 'Mode glyph', node: 'FRAME', selector: '.muxui-color-mode-toggle__glyph', bind: ['size'], when: animated },
      {
        id: 'icon',
        parent: 'root',
        name: 'muxui-color-mode-toggle__icon',
        node: 'INSTANCE',
        of: (variant) => (variant.axes.mode === 'dark' ? 'lucide/moon' : 'lucide/sun'),
        selector: '.muxui-color-mode-toggle__icon',
        bind: ['size', 'text'],
        when: (variant) => !animated(variant),
      },
    ],
    preview: ['mode=light,state=default,size=md,appearance=animated', 'mode=dark,state=default,size=md,appearance=animated', 'mode=light,state=default,size=md,appearance=icon', 'mode=light,state=focus-visible,size=md,appearance=animated'],
    notes: [
      'Animated draws a sun that morphs into a moon in SVG; the record draws its glyph frame only, since its circles and mask are not record parts.',
      'Icon is a ghost IconButton showing a Lucide sun or moon instance by mode.',
      'The fixture is not persisted, so the toggle never writes the document\'s colour mode.',
      'React leads: the xs size is new, so Size leaves it out until the sync job draws it (#627).',
    ],
  }],
};
