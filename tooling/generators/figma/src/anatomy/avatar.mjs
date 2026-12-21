// A one-pixel image that loads offline, so the image variants show the image over the hidden fallback.
const IMAGE = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%221%22 height=%221%22/%3E';
const fallback = { $h: 'Avatar.Fallback', children: 'AB' };
const showsInitials = (variant) => variant.axes.content === 'initials';

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'avatar',
  components: [{
    name: 'Avatar',
    component: 'Avatar.Root',
    axes: [
      // The library draws the named sizes; React also takes any length, so size has no finite list to read them from.
      { name: 'Size', values: { sm: { size: 'sm' }, md: { size: 'md' }, lg: { size: 'lg' } }, default: 'md' },
      { name: 'Content', values: { initials: { children: [fallback] }, image: { children: [{ $h: 'Avatar.Image', src: IMAGE, alt: '' }, fallback] } } },
    ],
    fixture: {},
    properties: [
      { name: 'Show initials', type: 'BOOLEAN', part: 'fallback', default: true },
      { name: 'Initials', type: 'TEXT', part: 'initials' },
      { name: 'Show image', type: 'BOOLEAN', part: 'image', default: true },
    ],
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-avatar', bind: ['fill', 'overlay', 'radius', 'size'] },
      { id: 'image', parent: 'root', name: 'muxui-avatar__image', node: 'FRAME', selector: '.muxui-avatar__image', bind: ['size'], layout: { placement: 'fill' }, when: (variant) => !showsInitials(variant) },
      {
        // Sized from its measured box (the whole avatar) rather than placed to fill: the applier does not rerun a filled auto-layout frame unchanged.
        id: 'fallback', parent: 'root', name: 'muxui-avatar__fallback', node: 'FRAME', selector: '.muxui-avatar__fallback', bind: ['padding', 'size'],
        layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER' }, when: showsInitials,
      },
      { id: 'initials', parent: 'fallback', node: 'TEXT', selector: '.muxui-avatar__fallback', bind: ['text'], when: showsInitials },
    ],
    preview: ['size=md,content=initials', 'size=sm,content=initials', 'size=lg,content=initials', 'size=md,content=image'],
    notes: [
      'The root is a grid stacking the image over the fallback; Figma has no auto layout there. The image fills the avatar, and the fallback takes its measured size, the whole avatar.',
      'An image variant shows the loaded image; the fallback is hidden, as React hides it once the image loads.',
    ],
  }],
};
