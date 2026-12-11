import { releaseElement } from 'motion/react';
import { collectAncestors, observeAncestorAttributes } from './motion-geometry.mjs';

// An overlay portals out of its trigger's scope, so every overlay reflects its result onto this marker, and whatever
// sits inside the overlay, a further overlay opened from there included, reads the marker as a reduced scope.
const REDUCED_MARKER = 'data-muxui-motion-reduced';
const MOTION_SCOPE_ATTRIBUTES = Object.freeze(['data-muxui-motion', REDUCED_MARKER]);
const CSS_EASINGS = Object.freeze({
  ease: [0.25, 0.1, 0.25, 1],
  'ease-in': [0.42, 0, 1, 1],
  'ease-out': [0, 0, 0.58, 1],
  'ease-in-out': [0.42, 0, 0.58, 1],
  linear: [0, 0, 1, 1],
  'step-start': () => 1,
  'step-end': (progress) => (progress >= 1 ? 1 : 0),
});
const MAX_LINEAR_EASING_POINTS = 1000;

function parseTime(value) {
  const match = /^(-?(?:\d+\.?\d*|\.\d+))(ms|s)$/u.exec(String(value ?? '').trim());
  if (!match) return null;
  const seconds = Number(match[1]);
  if (!Number.isFinite(seconds)) return null;
  return match[2] === 'ms' ? seconds / 1000 : seconds;
}

function parseEasing(value) {
  const normalized = String(value ?? '').trim().toLowerCase();
  if (Object.hasOwn(CSS_EASINGS, normalized)) return CSS_EASINGS[normalized];
  const match = /^cubic-bezier\(([^)]+)\)$/u.exec(normalized);
  if (match) {
    const parts = match[1].split(',').map((part) => part.trim());
    if (parts.length !== 4 || parts.some((part) => part === '')) return null;
    const values = parts.map(Number);
    return values.every(Number.isFinite) && values[0] >= 0 && values[0] <= 1 && values[2] >= 0 && values[2] <= 1
      ? values
      : null;
  }
  const linearMatch = /^linear\(([^)]+)\)$/u.exec(normalized);
  if (!linearMatch) return null;
  const parts = linearMatch[1].split(',').map((part) => part.trim());
  if (parts.some((part) => part === '')) return null;
  const points = parts.map(Number);
  if (points.length < 2 || points.length > MAX_LINEAR_EASING_POINTS || !points.every(Number.isFinite)) return null;
  return (progress) => {
    const position = Math.min(points.length - 1, Math.max(0, progress * (points.length - 1)));
    const index = Math.floor(position);
    const remainder = position - index;
    return index === points.length - 1 ? points[index] : points[index] + (points[index + 1] - points[index]) * remainder;
  };
}

function transitionRole(durationRole, easingRole) {
  if (durationRole === 'interaction' && easingRole === 'interaction') return 'interaction';
  if (durationRole === 'reveal' && easingRole === 'reveal') return 'reveal';
  if (durationRole === 'exit' && easingRole === 'dismiss') return 'dismiss';
  if (durationRole === 'state' && easingRole === 'interaction') return 'state';
  if (durationRole === 'content-resize' && easingRole === 'interaction') return 'content-resize';
  if (durationRole === 'modal-enter' && easingRole === 'modal') return 'modal';
  if (durationRole === 'exit' && easingRole === 'modal') return 'modal-dismiss';
  if (durationRole === 'progress' && easingRole === 'progress') return 'progress';
  return null;
}

function readSpringSettings(style, durationRole, easingRole) {
  const role = transitionRole(durationRole, easingRole);
  if (!role) return { visualDuration: null, bounce: 0 };
  const bounce = Number(style.getPropertyValue(`--muxui-semantic-motion-${role}-transition-spring-bounce`).trim());
  const visualDuration = parseTime(style.getPropertyValue(`--muxui-semantic-motion-${role}-transition-spring-visual-duration`));
  return {
    visualDuration: visualDuration !== null && visualDuration >= 0 ? visualDuration : null,
    bounce: Number.isFinite(bounce) && bounce >= 0 && bounce <= 1 ? bounce : 0,
  };
}

function hasReducedScope(node) {
  let current = node;
  while (current) {
    if (current.getAttribute('data-muxui-motion') === 'reduced') return true;
    // A node's own marker is its output, not an input, or a reduction would hold itself on.
    if (current !== node && current.hasAttribute(REDUCED_MARKER)) return true;
    current = current.parentElement;
  }
  return false;
}

function isReducedMotion(node, triggerNode) {
  const systemReduced = typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return systemReduced || hasReducedScope(node) || hasReducedScope(triggerNode);
}

/**
 * Resolve a role's composite as a tween: its settle duration and `linear()`
 * curve (or the base duration and easing when the composite is absent).
 */
export function resolvedMotionTransition(node, triggerNode, durationRole = 'interaction', easingRole = 'interaction') {
  if (typeof window === 'undefined' || !node || isReducedMotion(node, triggerNode)) return null;
  const role = transitionRole(durationRole, easingRole);
  if (!role) return null;
  const style = window.getComputedStyle(node);
  const transitionPrefix = `--muxui-semantic-motion-${role}-transition`;
  const duration = parseTime(style.getPropertyValue(`${transitionPrefix}-duration`))
    ?? parseTime(style.getPropertyValue(`--muxui-semantic-motion-${durationRole}-duration`));
  const easing = parseEasing(style.getPropertyValue(`${transitionPrefix}-easing`))
    ?? parseEasing(style.getPropertyValue(`--muxui-semantic-motion-${easingRole}-easing`));
  if (duration === null || duration <= 0 || !easing) return null;
  return { duration, ease: easing };
}

/**
 * Resolve a role's Motion spring for physical values. `visualDuration` and
 * `bounce` are the perceived spring settings Motion runs, so JS springs keep
 * the role's perceived timing; bounce zero keeps utility surfaces from
 * overshooting. `duration` is the role composite's settle duration, the bound
 * for the whole interpolation including the spring's tail, and `opacity` is a
 * tween on the same composite, so opacity follows the CSS curve.
 */
export function resolvedMotionSpring(node, triggerNode, durationRole = 'interaction', easingRole = 'interaction') {
  const transition = resolvedMotionTransition(node, triggerNode, durationRole, easingRole);
  if (!transition) return null;
  const style = window.getComputedStyle(node);
  const spring = readSpringSettings(style, durationRole, easingRole);
  return {
    type: 'spring',
    duration: transition.duration,
    visualDuration: spring.visualDuration ?? transition.duration,
    bounce: spring.bounce,
    opacity: { type: 'tween', duration: transition.duration, ease: transition.ease },
  };
}

// Stops an element's Motion animation and releases the element. Motion 15 still writes a stopped animation's value on
// the element's next frame, over any style written meanwhile, and starts the element's next animation from that value;
// releasing drops both. Re-check this behaviour on the next Motion upgrade.
export function stopAndRelease(controls, element) {
  controls?.stop();
  if (element) releaseElement(element);
}

// Jumps an animation to its end, as reduced motion wants. React Aria waits for an exiting overlay's animations to
// finish before it unmounts it, and a cancelled one never does, so an animation that can end is finished; only one
// with no finite end, which finish() would throw on, is cancelled.
export function endAnimation(animation) {
  const rate = animation.playbackRate;
  const end = animation.effect?.getComputedTiming().endTime;
  if (rate < 0 || (rate > 0 && typeof end === 'number' && Number.isFinite(end))) animation.finish();
  else animation.cancel();
}

// Watches the opener a ref holds while it is replaced or moved. A moved or replaced opener is always detached from a
// parent in the watched chain, so childList there sees it. An opener that has left the page (a closed menu's item, a
// node mid-move) keeps the result it last gave. Any watched mutation that finds the opener connected reads it again,
// re-watching its chain if that changed, so its return to a watched parent is seen even when that parent's area changed
// while it was away.
// Two gaps are accepted: an opener whose ref is still empty when the overlay opens, and a detached opener re-inserted
// under a parent outside the last watched chain, are each picked up only at the next watched mutation, and keep the last
// reading meanwhile.
function followOpener(node, openerRef, onChange) {
  let openerReduced = false;
  let watched = [];
  const update = () => {
    const opener = openerRef.current;
    if (opener?.isConnected) openerReduced = hasReducedScope(opener);
    onChange(isReducedMotion(node, null) || openerReduced);
  };
  if (typeof MutationObserver === 'undefined') return [update, () => {}];
  const observer = new MutationObserver((records) => {
    const opener = openerRef.current;
    if (opener?.isConnected) {
      const next = collectAncestors(node, opener);
      if (next.length !== watched.length || next.some((element, index) => element !== watched[index])) watch(next);
      update();
    } else if (records.some((record) => record.type === 'attributes')) update();
  });
  const watch = (elements) => {
    observer.disconnect();
    watched = elements;
    for (const element of elements) observer.observe(element, { attributes: true, attributeFilter: MOTION_SCOPE_ATTRIBUTES, childList: true });
  };
  watch(collectAncestors(node, openerRef.current));
  return [update, () => observer.disconnect()];
}

/**
 * Reports whether reduced motion applies to `node`, read on it and on `triggerNode`. A ref in place of an element
 * follows the element it holds as it is replaced or moved while the overlay is open.
 */
export function observeReducedMotion(node, triggerNode, onChange) {
  let update;
  let stopObserving;
  if (triggerNode && 'current' in triggerNode) [update, stopObserving] = followOpener(node, triggerNode, onChange);
  else {
    update = () => onChange(isReducedMotion(node, triggerNode));
    stopObserving = observeAncestorAttributes([node, triggerNode], MOTION_SCOPE_ATTRIBUTES, update);
  }
  update();
  const media = node.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)');
  media?.addEventListener?.('change', update);
  if (!media?.addEventListener) media?.addListener?.(update);
  return () => {
    stopObserving();
    media?.removeEventListener?.('change', update);
    if (!media?.removeEventListener) media?.removeListener?.(update);
  };
}
