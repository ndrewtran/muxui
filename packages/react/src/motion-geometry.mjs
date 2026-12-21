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

// How far an unscaled element's painted size can be from the size its computed style adds up to. Chromium, Firefox and
// WebKit all stay under 0.05px, which comes from fractional padding; a real scale this close to 1 moves nothing visibly.
const SCALE_TOLERANCE = 0.1;

/** `painted` over the element's own size on one axis: exactly 1 when they match, and always a positive number. */
function axisScale(painted, style, offsetSize, axis, sides) {
  const size = Number.parseFloat(style[axis]);
  // The computed size keeps the fraction that offsetWidth rounds away.
  let layout = style.boxSizing === 'border-box' ? size : sides.reduce((sum, side) => (
    sum + (Number.parseFloat(style[`border${side}Width`]) || 0) + (Number.parseFloat(style[`padding${side}`]) || 0)
  ), size);
  let tolerance = SCALE_TOLERANCE;
  // The computed size of a content box leaves out a scrollbar that takes room, so there the rounded size has to do.
  if (offsetSize - layout > 1) {
    layout = offsetSize;
    tolerance += 0.5;
  }
  const ratio = painted / layout;
  if (!Number.isFinite(ratio) || ratio <= 0 || Math.abs(painted - layout) < tolerance) return 1;
  return ratio;
}

/**
 * Viewport pixels per CSS pixel of `element`, for turning a measured box back into CSS pixels. It is measured, not read
 * from the transforms above the element, since those do not all apply to it: a dialog in the top layer leaves them behind.
 */
export function layoutScale(element) {
  const { width, height } = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  return {
    x: axisScale(width, style, element.offsetWidth, 'width', ['Left', 'Right']),
    y: axisScale(height, style, element.offsetHeight, 'height', ['Top', 'Bottom']),
  };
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
