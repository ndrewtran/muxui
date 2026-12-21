import React from 'react';

// Helpers the motion modules share: a forwarded-ref bridge, the geometry
// comparison and FLIP transform behind their travelling indicators, and the
// ancestor watching behind their reduced-motion scopes.

/**
 * Hands `node` to a forwarded ref and returns the function that detaches it, for
 * the caller's own callback ref to return. React 19 runs a returned function in
 * place of calling the ref with null, so the caller also resets its own state
 * there. A callback ref that returned a cleanup gets that cleanup and no null
 * call; any other callback ref gets null, and an object ref gets `current = null`.
 */
export function attachRef(ref, node) {
  const cleanup = typeof ref === 'function' ? ref(node) : undefined;
  if (ref && typeof ref !== 'function') ref.current = node;
  return () => {
    if (typeof cleanup === 'function') cleanup();
    else if (typeof ref === 'function') ref(null);
    else if (ref) ref.current = null;
  };
}

/**
 * Tracks a motion host's root node in state while forwarding it to `rootRef`.
 * Returns the node and the callback ref to place on the host.
 */
export function useRootRef(rootRef) {
  const [root, setRoot] = React.useState(null);
  const setRootRef = React.useCallback((node) => {
    setRoot(node);
    const detach = attachRef(rootRef, node);
    return () => {
      detach();
      setRoot(null);
    };
  }, [rootRef]);
  return [root, setRootRef];
}

const GEOMETRY_TOLERANCE = 0.5;

/** True when both boxes exist and no edge or size differs by half a pixel or more. */
export function sameGeometry(first, second) {
  if (!first || !second) return false;
  return Math.abs(first.left - second.left) < GEOMETRY_TOLERANCE
    && Math.abs(first.top - second.top) < GEOMETRY_TOLERANCE
    && Math.abs(first.width - second.width) < GEOMETRY_TOLERANCE
    && Math.abs(first.height - second.height) < GEOMETRY_TOLERANCE;
}

const CORNERS = ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius'];

/** The four computed corner radii of `element`, clockwise from top left, for a layer drawn over it to take its shape. */
export function cornerRadii(element) {
  const style = getComputedStyle(element);
  return CORNERS.map((corner) => style[corner]);
}

/** Gives `node` the corner radii `cornerRadii` read; without them the node keeps its own. */
export function applyCornerRadii(node, radii) {
  if (!radii) return;
  CORNERS.forEach((corner, index) => {
    node.style[corner] = radii[index];
  });
}

/**
 * The `round` part of an `inset()` that clips a `width` by `height` box to `radii`. Percentages in a clip resolve
 * against the clipped element, not the inset box, so they resolve to pixels here; a value that is neither a length
 * in px nor a percentage clips square.
 */
export function insetRadius(radii, width, height) {
  if (!radii) return '0px';
  const resolve = (value, size) => (value.endsWith('%') ? (Number.parseFloat(value) / 100) * size : Number.parseFloat(value)) || 0;
  const pairs = radii.map((radius) => {
    const [x, y = x] = radius.trim().split(/\s+/u);
    return [resolve(x, width), resolve(y, height)];
  });
  return `${pairs.map(([x]) => `${x}px`).join(' ')} / ${pairs.map(([, y]) => `${y}px`).join(' ')}`;
}

/** The transform that draws `target` where `current` is, for animating to identity. */
export function transformFrom(current, target) {
  const scaleX = target.width > 0 ? current.width / target.width : 1;
  const scaleY = target.height > 0 ? current.height / target.height : 1;
  return `translate3d(${current.left - target.left}px, ${current.top - target.top}px, 0) scale(${scaleX}, ${scaleY})`;
}

/** Each element and every ancestor of it, once, nearest first. */
export function collectAncestors(...elements) {
  const ancestors = new Set();
  for (const element of elements) {
    let current = element;
    while (current) {
      ancestors.add(current);
      current = current.parentElement;
    }
  }
  return [...ancestors];
}

/**
 * Calls `onChange` when any of `attributes` changes on the elements or their
 * ancestors. Returns the function that stops watching.
 */
export function observeAncestorAttributes(elements, attributes, onChange) {
  if (typeof MutationObserver === 'undefined') return () => {};
  const observer = new MutationObserver(onChange);
  for (const ancestor of collectAncestors(...elements)) {
    observer.observe(ancestor, { attributes: true, attributeFilter: attributes });
  }
  return () => observer.disconnect();
}

/**
 * How far the transforms on `element` and its ancestors scale it, for turning a measured box back into CSS pixels. Read
 * from the transforms, since a measured width over the rounded offsetWidth drifts by pixels across a long list.
 */
export function layoutScale(element) {
  let x = 1;
  let y = 1;
  for (const node of collectAncestors(element)) {
    const { scale, transform } = getComputedStyle(node);
    if (scale && scale !== 'none') {
      const [scaleX, scaleY = scaleX] = scale.split(' ').map(Number);
      x *= scaleX;
      y *= scaleY;
    }
    // Older jsdom releases, which a consumer's tests may run in, have no DOMMatrix.
    if (transform && transform !== 'none' && typeof DOMMatrix !== 'undefined') {
      const { a, b, c, d } = new DOMMatrix(transform);
      x *= Math.hypot(a, b);
      y *= Math.hypot(c, d);
    }
  }
  // A box scaled to nothing measures as nothing at any scale.
  return { x: x || 1, y: y || 1 };
}

/**
 * The box of `node` in the scrolled content of `host`, which is where an absolutely positioned child of `host` sits. It
 * is in the host's own CSS pixels: a Dialog scales up as it opens, which shrinks the measured boxes but not the borders
 * and scroll offsets. A caller that measures many nodes at once reads `scale` once.
 */
export function boxWithin(host, node, scale) {
  if (!node) return null;
  const { x, y } = scale ?? layoutScale(host);
  const hostRect = host.getBoundingClientRect();
  const nodeRect = node.getBoundingClientRect();
  return {
    left: (nodeRect.left - hostRect.left) / x + host.scrollLeft - host.clientLeft,
    top: (nodeRect.top - hostRect.top) / y + host.scrollTop - host.clientTop,
    width: nodeRect.width / x,
    height: nodeRect.height / y,
  };
}
