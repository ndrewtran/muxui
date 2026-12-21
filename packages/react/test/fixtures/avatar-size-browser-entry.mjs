import React from 'react';
import { hydrateRoot } from 'react-dom/client';
import { Avatar } from '../../src/supplemental/avatar.ts';

const h = React.createElement;
const wide = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%221200%22 height=%22900%22/%3E';
const sizes = {
  sm: 'sm', md: 'md', lg: 'lg', 24: 24, 40: 40, 56: 56, 96: 96, rem: '6rem',
  clamp: 'clamp(3.5rem, 20vw, 6rem)', var: 'var(--profile-avatar)', unset: 'var(--nope)',
};

/** One avatar with initials and one with an image at each size, and named and custom avatars nested in a custom one. */
export function AvatarSizes() {
  return h('div', null,
    ...Object.entries(sizes).flatMap(([name, size]) => [
      h(Avatar.Root, { key: name, id: `initials-${name}`, size }, h(Avatar.Fallback, null, 'WM')),
      h(Avatar.Root, { key: `${name}-image`, id: `image-${name}`, size }, h(Avatar.Image, { src: wide, alt: '' }), h(Avatar.Fallback, null, 'WM')),
    ]),
    h(Avatar.Root, { size: 96 }, h(Avatar.Fallback, null,
      h(Avatar.Root, { id: 'nested-md' }, h(Avatar.Fallback, null, 'A')),
      h(Avatar.Root, { id: 'nested-24', size: 24 }, h(Avatar.Fallback, null, 'A')))));
}

// The test imports this module for its server markup, then hydrates the page once it has measured that markup.
if (typeof window !== 'undefined') {
  window.__muxuiHydrateAvatars = () => new Promise((done) => {
    function Hydrated() {
      React.useEffect(done, []);
      return h(AvatarSizes);
    }
    hydrateRoot(document.getElementById('root'), h(Hydrated), { onRecoverableError: (error) => { throw error; } });
  });
}
