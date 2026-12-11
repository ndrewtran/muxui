// Images that load offline: a 240 by 144 picture, and a source that fails so the fallback shows.
const PICTURE = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22240%22 height=%22144%22/%3E';
const BROKEN = 'data:image/png;base64,AA==';

/** @type {import('../anatomy.mjs').Anatomy} */
export default {
  family: 'image',
  components: [{
    name: 'Image',
    component: 'Image',
    axes: [
      { prop: 'radius', values: ['none', 'sm', 'md', 'lg', 'full'] },
      { prop: 'fit', values: ['cover', 'contain', 'fill', 'none'] },
      { name: 'Source', values: { primary: {}, fallback: { src: BROKEN, fallbackSrc: PICTURE } } },
    ],
    // The caller sizes an image; the style gives the frame its size, as a layout would.
    fixture: { src: PICTURE, alt: '', width: 240, height: 144, style: { width: '240px', height: '144px' } },
    parts: [
      { id: 'root', node: 'FRAME', selector: '.muxui-image', bind: ['radius', 'size'] },
      // The picture itself: a layer filling the frame, for the image fill.
      { id: 'content', parent: 'root', name: 'Image content', node: 'FRAME', selector: '.muxui-image', bind: [], layout: { placement: 'fill' } },
    ],
    preview: ['radius=none,fit=cover,source=primary', 'radius=md,fit=cover,source=primary', 'radius=full,fit=cover,source=primary', 'radius=none,fit=cover,source=fallback'],
    notes: [
      'The image is an img element; Figma draws it as a frame with an Image content layer for the picture.',
      'Every radius and fit is drawn with the primary and the fallback source, as React allows; the library has fewer variants.',
    ],
  }],
};
