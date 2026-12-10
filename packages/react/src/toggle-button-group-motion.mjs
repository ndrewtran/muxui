import React from 'react';
import { animate } from 'motion/react';
import { observeHoverLayer } from './hover-layer-motion.mjs';
import { applyCornerRadii, cornerRadii, insetRadius, observeAncestorAttributes, sameGeometry, useRootRef } from './motion-geometry.mjs';
import { observeReducedMotion, resolvedMotionSpring } from './motion.mjs';

const BUTTON_SELECTOR = '.muxui-toggle-button';
const SELECTED_SELECTOR = '[data-muxui-state-selected], [aria-checked="true"], [aria-pressed="true"]';
const UNAVAILABLE_SELECTOR = '[data-muxui-state-disabled], [aria-disabled="true"], [disabled]';
const FOCUS_SELECTOR = ':focus-visible, [data-muxui-state-focus-visible]';
const HOVER_READY_ATTRIBUTE = 'data-muxui-toggle-hover-ready';
const FOCUS_READY_ATTRIBUTE = 'data-muxui-toggle-focus-ready';
const READY_ATTRIBUTE = 'data-muxui-toggle-motion-ready';
const REDUCED_ATTRIBUTE = 'data-muxui-toggle-motion-reduced';
const INTERNAL_ATTRIBUTE = 'data-muxui-toggle-motion-internal';

function directButtons(root) {
  if (!root) return [];
  return [...root.querySelectorAll(BUTTON_SELECTOR)]
    .filter((button) => button.closest('.muxui-toggle-button-group') === root
      && !button.closest(`[${INTERNAL_ATTRIBUTE}]`));
}

function selectedButton(root) {
  return directButtons(root).find((button) => button.matches(SELECTED_SELECTOR)) ?? null;
}

function buttonKey(button) {
  return button?.getAttribute('data-key') ?? button?.id ?? button?.getAttribute('aria-label') ?? button?.textContent?.trim() ?? null;
}

function geometry(root, button) {
  if (!root || !button) return null;
  const rootRect = root.getBoundingClientRect();
  const buttonRect = button.getBoundingClientRect();
  if (!buttonRect.width || !buttonRect.height) return null;
  return {
    left: buttonRect.left - rootRect.left + root.scrollLeft - root.clientLeft,
    top: buttonRect.top - rootRect.top + root.scrollTop - root.clientTop,
    width: buttonRect.width,
    height: buttonRect.height,
    // The fill takes the shape of the button it covers, so a consumer's rounded or spaced buttons need no fill override.
    radii: cornerRadii(button),
  };
}

function readGeometry(node, fallback) {
  if (!node) return fallback;
  const values = ['left', 'top', 'width', 'height'].map((property) => Number.parseFloat(node.style[property]));
  return values.every(Number.isFinite)
    ? { left: values[0], top: values[1], width: values[2], height: values[3] }
    : fallback;
}

function setGeometry(node, target) {
  if (!node || !target) return;
  Object.assign(node.style, {
    left: `${target.left}px`,
    top: `${target.top}px`,
    width: `${target.width}px`,
    height: `${target.height}px`,
  });
  applyCornerRadii(node, target.radii);
}

function applyClip(foreground, target) {
  if (!foreground || !target) return;
  const right = `calc(100% - ${target.left + target.width}px)`;
  const bottom = `calc(100% - ${target.top + target.height}px)`;
  foreground.style.clipPath = `inset(${target.top}px ${right} ${bottom} ${target.left}px round ${insetRadius(target.radii, target.width, target.height)})`;
  foreground.style.opacity = '1';
}

function interpolateTrailingGeometry(from, target, progress, vertical) {
  const value = Math.min(1, Math.max(0, progress));
  if (value >= 0.9999) return target;
  const left = from.left + ((target.left - from.left) * value);
  const top = from.top + ((target.top - from.top) * value);
  const width = from.width + ((target.width - from.width) * value);
  const height = from.height + ((target.height - from.height) * value);
  const distance = vertical ? target.top - from.top : target.left - from.left;
  const sizeDelta = vertical ? target.height - from.height : target.width - from.width;
  const direction = Math.sign(distance) || Math.sign(sizeDelta);
  const stretch = Math.sin(Math.PI * value) * Math.min(12, Math.max(Math.abs(distance) * 0.12, Math.abs(sizeDelta) * 0.2));
  // The travelling fill already has the shape of the button it travels to.
  const { radii } = target;
  if (!direction || stretch < 0.01) return { left, top, width, height, radii };
  if (vertical) {
    return {
      left,
      top: top - (direction > 0 ? stretch * 0.3 : stretch * 0.7),
      width,
      height: height + stretch,
      radii,
    };
  }
  return {
    left: left - (direction > 0 ? stretch * 0.3 : stretch * 0.7),
    top,
    width: width + stretch,
    height,
    radii,
  };
}

function removeIds(node) {
  node.removeAttribute('id');
  for (const child of node.querySelectorAll('[id]')) child.removeAttribute('id');
}

function refreshForeground(foreground, root) {
  const buttons = directButtons(root);
  const rootRect = root.getBoundingClientRect();
  foreground.replaceChildren(...buttons.map((button) => {
    const rect = button.getBoundingClientRect();
    const style = getComputedStyle(button);
    const copy = button.cloneNode(true);
    removeIds(copy);
    copy.removeAttribute('role');
    copy.removeAttribute('tabindex');
    copy.removeAttribute('data-muxui-state-selected');
    copy.removeAttribute('aria-checked');
    copy.removeAttribute('aria-pressed');
    copy.removeAttribute('data-muxui-state-focused');
    copy.removeAttribute('data-muxui-state-focus-visible');
    copy.removeAttribute('data-muxui-state-hovered');
    copy.removeAttribute('data-muxui-state-pressed');
    copy.removeAttribute('disabled');
    copy.removeAttribute('aria-disabled');
    copy.classList.add('muxui-toggle-button-group__motion-label');
    copy.setAttribute('aria-hidden', 'true');
    copy.setAttribute('inert', '');
    Object.assign(copy.style, {
      left: `${rect.left - rootRect.left + root.scrollLeft - root.clientLeft}px`,
      top: `${rect.top - rootRect.top + root.scrollTop - root.clientTop}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      font: style.font,
      letterSpacing: style.letterSpacing,
      lineHeight: style.lineHeight,
      opacity: style.opacity,
    });
    return copy;
  }));
}

function observeToggleButtonSelection(root, selectionMode) {
  if (!root || selectionMode !== 'single') return undefined;

  const document = root.ownerDocument;
  const view = document.defaultView;
  const indicator = document.createElement('span');
  const foreground = document.createElement('span');
  indicator.className = 'muxui-toggle-button-group__motion-indicator';
  foreground.className = 'muxui-toggle-button-group__motion-foreground';
  indicator.setAttribute('aria-hidden', 'true');
  foreground.setAttribute('aria-hidden', 'true');
  foreground.setAttribute('inert', '');
  indicator.setAttribute(INTERNAL_ATTRIBUTE, 'true');
  foreground.setAttribute(INTERNAL_ATTRIBUTE, 'true');
  indicator.style.opacity = '0';
  foreground.style.opacity = '0';
  foreground.style.clipPath = 'inset(100%)';
  root.append(indicator, foreground);
  root.setAttribute('data-muxui-toggle-motion', 'single');

  let active = true;
  let reduced = null;
  let controls = null;
  let pendingFrame = null;
  let currentKey = null;
  let currentTarget = null;
  let visible = false;
  const observedButtons = new Set();

  const vertical = () => root.getAttribute('aria-orientation') === 'vertical'
    || root.getAttribute('data-muxui-state-orientation') === 'vertical';

  const stop = () => {
    const previousControls = controls;
    controls = null;
    previousControls?.stop();
    root.removeAttribute('data-muxui-toggle-motion-trailing');
  };

  const setLayers = (target, opacity = 1) => {
    setGeometry(indicator, target);
    indicator.style.opacity = String(opacity);
    if (target) applyClip(foreground, target);
    foreground.style.opacity = String(opacity);
  };

  const settle = (target) => {
    stop();
    if (!target) {
      indicator.style.opacity = '0';
      foreground.style.opacity = '0';
      foreground.style.clipPath = 'inset(100%)';
      root.removeAttribute(READY_ATTRIBUTE);
      visible = false;
      currentTarget = null;
      return;
    }
    setLayers(target);
    root.setAttribute(READY_ATTRIBUTE, 'true');
    visible = true;
    currentTarget = target;
  };

  const updateObservedButtons = () => {
    const buttons = new Set(directButtons(root));
    for (const button of observedButtons) {
      if (!buttons.has(button)) {
        resizeObserver?.unobserve(button);
        observedButtons.delete(button);
      }
    }
    for (const button of buttons) {
      if (!observedButtons.has(button)) {
        resizeObserver?.observe(button);
        observedButtons.add(button);
      }
    }
  };

  const sync = (immediate = false, forceRefresh = false) => {
    pendingFrame = null;
    if (!active) return;
    updateObservedButtons();
    const button = selectedButton(root);
    const nextKey = buttonKey(button);
    const target = geometry(root, button);
    const selectedIsDisabled = button?.matches(UNAVAILABLE_SELECTOR);
    if (selectedIsDisabled) {
      currentKey = nextKey;
      settle(null);
      return;
    }
    if (!target) {
      currentKey = nextKey;
      settle(null);
      return;
    }

    if (!currentTarget || !visible) {
      currentKey = nextKey;
      refreshForeground(foreground, root);
      settle(target);
      return;
    }

    // A class or style change can reshape the selected button without resizing it, so its corners count as a change.
    const changed = nextKey !== currentKey || !sameGeometry(currentTarget, target) || String(currentTarget.radii) !== String(target.radii);
    if (!changed && !forceRefresh) return;
    if (!changed && forceRefresh) {
      refreshForeground(foreground, root);
      settle(target);
      currentKey = nextKey;
      return;
    }

    const from = { ...readGeometry(indicator, currentTarget ?? target), radii: target.radii };
    currentKey = nextKey;
    currentTarget = target;
    refreshForeground(foreground, root);
    stop();
    const transition = !immediate && !reduced && !sameGeometry(from, target)
      ? resolvedMotionSpring(indicator, button, 'state', 'interaction')
      : null;
    if (!transition) {
      settle(target);
      return;
    }

    root.setAttribute(READY_ATTRIBUTE, 'true');
    visible = true;
    setLayers(from);
    root.setAttribute('data-muxui-toggle-motion-trailing', 'true');
    let nextControls = null;
    nextControls = animate(0, 1, {
      ...transition,
      onUpdate: (progress) => {
        if (!active || controls !== nextControls) return;
        const frame = interpolateTrailingGeometry(from, target, progress, vertical());
        setGeometry(indicator, frame);
        indicator.style.opacity = '1';
        applyClip(foreground, frame);
      },
      onComplete: () => {
        if (controls !== nextControls) return;
        controls = null;
        root.removeAttribute('data-muxui-toggle-motion-trailing');
        settle(target);
      },
    });
    controls = nextControls;
    nextControls.then?.(() => {
      if (controls === nextControls) {
        controls = null;
        root.removeAttribute('data-muxui-toggle-motion-trailing');
        settle(target);
      }
    });
  };

  const scheduleSync = (immediate = false, forceRefresh = false) => {
    if (immediate) {
      sync(true, forceRefresh);
      return;
    }
    if (pendingFrame !== null || !active) return;
    pendingFrame = typeof view?.requestAnimationFrame === 'function'
      ? view.requestAnimationFrame(() => sync(false, forceRefresh))
      : setTimeout(() => sync(false, forceRefresh), 0);
  };

  const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => scheduleSync(true, true));
  const disconnectReduced = observeReducedMotion(root, null, (nextReduced) => {
    if (reduced === nextReduced) return;
    reduced = nextReduced;
    root.toggleAttribute(REDUCED_ATTRIBUTE, nextReduced);
    if (nextReduced) stop();
    scheduleSync(true, true);
  });
  const reshapes = (record) => record.type === 'attributes' && (record.attributeName === 'class' || record.attributeName === 'style');
  const mutationObserver = typeof MutationObserver === 'undefined' ? null : new MutationObserver((records) => {
    let buttons = null;
    // A class or style change counts on the group or one of its buttons, not on what a button holds, such as an animated icon.
    const meaningfulRecords = records.filter((record) => !record.target.closest?.(`[${INTERNAL_ATTRIBUTE}]`)
      && (!reshapes(record) || record.target === root || (buttons ??= directButtons(root)).includes(record.target)));
    if (!meaningfulRecords.length) return;
    if (meaningfulRecords.some((record) => record.type === 'childList' || record.type === 'characterData')) {
      refreshForeground(foreground, root);
    }
    // No user action starts a class or style change, so the fill jumps to the new shape or place, as it does for a resize.
    // A sync already waiting for its frame, such as a selection's, reads the change too and keeps its travel.
    scheduleSync(pendingFrame === null && meaningfulRecords.every(reshapes));
  });
  mutationObserver?.observe(root, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    // Selection, availability, direction, and the class and style that can reshape the group's buttons.
    attributeFilter: ['aria-checked', 'aria-pressed', 'data-muxui-state-selected', 'data-muxui-state-disabled', 'disabled', 'aria-disabled', 'dir', 'class', 'style'],
  });
  resizeObserver?.observe(root);
  updateObservedButtons();
  const onResize = () => scheduleSync(true, true);
  const onScroll = () => scheduleSync(true, true);
  view?.addEventListener('resize', onResize);
  root.addEventListener('scroll', onScroll, { passive: true });
  sync(true, true);

  return () => {
    active = false;
    if (pendingFrame !== null) {
      if (typeof view?.cancelAnimationFrame === 'function') view.cancelAnimationFrame(pendingFrame);
      clearTimeout(pendingFrame);
    }
    mutationObserver?.disconnect();
    resizeObserver?.disconnect();
    disconnectReduced();
    stop();
    view?.removeEventListener('resize', onResize);
    root.removeEventListener('scroll', onScroll);
    indicator.remove();
    foreground.remove();
    root.removeAttribute('data-muxui-toggle-motion');
    root.removeAttribute(READY_ATTRIBUTE);
    root.removeAttribute(REDUCED_ATTRIBUTE);
    root.removeAttribute('data-muxui-toggle-motion-trailing');
  };
}

/**
 * The hover layer of a group in either selection mode. It lands on any enabled
 * button, selected ones included: the single-select fill and a multi-select
 * button's solid background paint over it, so it crosses them out of sight.
 */
function observeToggleButtonHover(root) {
  if (!root) return undefined;

  const layer = root.ownerDocument.createElement('span');
  layer.className = 'muxui-toggle-button-group__hover';
  layer.setAttribute('aria-hidden', 'true');
  layer.setAttribute(INTERNAL_ATTRIBUTE, 'true');
  // First, so the last button stays the group's last child for its divider rule.
  root.prepend(layer);
  const stop = observeHoverLayer({ root, layer, items: () => directButtons(root), shaped: true });
  root.setAttribute(HOVER_READY_ATTRIBUTE, 'true');

  return () => {
    stop();
    layer.remove();
    root.removeAttribute(HOVER_READY_ATTRIBUTE);
  };
}

/**
 * The keyboard focus ring of a group in either selection mode: one layer above the
 * single-select fill and its label copies, clipped to the focused member's padding
 * box. The CSS owns its look; this places it. The layer covers the group's border
 * box and inherits its radii, so its padding edge, which its border sets in by the
 * group's border plus the CSS gap, follows the group's clip at any radius; it draws
 * the ring along the member's sides on the clip. Its edge child covers the member's
 * padding box less the gap and draws the member's other sides, so no part of the
 * ring paints twice. Lengths are in the group's own layout pixels, so a scaled
 * ancestor scales the ring once. A member that paints its own selected fill lends
 * the ring its own selected text colour, from its own colour scope.
 */
function observeToggleButtonFocus(root) {
  if (!root) return undefined;

  const document = root.ownerDocument;
  const view = document.defaultView;
  const layer = document.createElement('span');
  const edge = document.createElement('span');
  layer.className = 'muxui-toggle-button-group__focus';
  edge.className = 'muxui-toggle-button-group__focus-edge';
  layer.setAttribute('aria-hidden', 'true');
  layer.setAttribute(INTERNAL_ATTRIBUTE, 'true');
  layer.append(edge);
  // First, like the hover layer, so the last button stays the group's last child.
  root.prepend(layer);
  root.setAttribute(FOCUS_READY_ATTRIBUTE, 'true');

  const gap = 'var(--muxui-toggle-button-group-focus-gap)';
  const width = 'var(--muxui-toggle-button-group-focus-width)';
  const sides = ['Top', 'Right', 'Bottom', 'Left'];
  const observedMembers = new Set();
  const resizeObserver = typeof view.ResizeObserver === 'function' ? new view.ResizeObserver(() => schedule()) : null;
  resizeObserver?.observe(root);

  const place = () => {
    cancel();
    const members = directButtons(root);
    // A member that grows or shrinks moves the others without resizing the group.
    for (const member of observedMembers) {
      if (!members.includes(member)) {
        resizeObserver?.unobserve(member);
        observedMembers.delete(member);
      }
    }
    for (const member of members) {
      if (!observedMembers.has(member)) {
        resizeObserver?.observe(member);
        observedMembers.add(member);
      }
    }
    const button = members.find((node) => node.matches(FOCUS_SELECTOR));
    layer.toggleAttribute('data-muxui-toggle-focus-visible', Boolean(button));
    if (!button) return;
    const selected = button.matches(SELECTED_SELECTOR);
    layer.toggleAttribute('data-muxui-toggle-focus-selected', selected);
    const sharedFill = root.matches(`[data-muxui-toggle-motion='single'][${READY_ATTRIBUTE}]`);
    if (selected && !sharedFill) {
      layer.style.setProperty('--muxui-toggle-button-group-focus-member-color', view.getComputedStyle(button).getPropertyValue('--muxui-semantic-color-neutral-80-fg'));
    } else {
      layer.style.removeProperty('--muxui-toggle-button-group-focus-member-color');
    }

    const group = root.getBoundingClientRect();
    const rect = button.getBoundingClientRect();
    const groupStyle = view.getComputedStyle(root);
    const style = view.getComputedStyle(button);
    const border = (from, side) => Number.parseFloat(from[`border${side}Width`]) || 0;
    // Viewport pixels per layout pixel, which a scaled ancestor changes. The computed width is the group's own,
    // unscaled and unrounded, where offsetWidth would round it.
    const layoutSize = (axis, [start, end]) => {
      const size = Number.parseFloat(groupStyle[axis]);
      if (groupStyle.boxSizing === 'border-box') return size;
      return size + [start, end].reduce((sum, side) => sum + border(groupStyle, side) + (Number.parseFloat(groupStyle[`padding${side}`]) || 0), 0);
    };
    // The computed size is serialized to a few decimals, so an unscaled group reads a hair off 1, which would tip a
    // member edge that lies on half a pixel to the other side of its rounding. Such a scale is 1.
    const scale = (painted, layout) => {
      const ratio = painted / layout || 1;
      return Math.abs(ratio - 1) < 0.001 ? 1 : ratio;
    };
    const scaleX = scale(group.width, layoutSize('width', ['Left', 'Right']));
    const scaleY = scale(group.height, layoutSize('height', ['Top', 'Bottom']));
    // Boxes paint on whole device pixels, so the clip and the edge do too, or their edges would blur.
    const ratio = view.devicePixelRatio || 1;
    const snap = (value) => Math.round(value * ratio) / ratio;
    // The member's padding box, as insets from the group's border box, in layout pixels.
    const inset = {
      Top: (snap(rect.top + (border(style, 'Top') * scaleY)) - snap(group.top)) / scaleY,
      Right: (snap(group.right) - snap(rect.right - (border(style, 'Right') * scaleX))) / scaleX,
      Bottom: (snap(group.bottom) - snap(rect.bottom - (border(style, 'Bottom') * scaleY))) / scaleY,
      Left: (snap(rect.left + (border(style, 'Left') * scaleX)) - snap(group.left)) / scaleX,
    };
    // A side on the group's clip is the layer's to draw; the edge draws the rest.
    const onClip = Object.fromEntries(sides.map((side) => [side, Math.abs(inset[side] - border(groupStyle, side)) < 0.5]));
    const boxWidth = (snap(group.right) - snap(group.left)) / scaleX;
    const boxHeight = (snap(group.bottom) - snap(group.top)) / scaleY;
    Object.assign(layer.style, {
      left: `${((snap(group.left) - group.left) / scaleX) + root.scrollLeft - border(groupStyle, 'Left')}px`,
      top: `${((snap(group.top) - group.top) / scaleY) + root.scrollTop - border(groupStyle, 'Top')}px`,
      width: `${boxWidth}px`,
      height: `${boxHeight}px`,
      borderWidth: sides.map((side) => `calc(${border(groupStyle, side)}px + ${gap})`).join(' '),
      clipPath: `inset(${sides.map((side) => `calc(${inset[side]}px + ${gap})`).join(' ')})`,
    });
    // The layer's padding box starts at the group's border plus the gap, so the gap cancels from the edge's offset. The
    // edge stops short of the layer's band along each side on the clip, where it draws nothing.
    const short = (side) => (onClip[side] ? width : '0px');
    Object.assign(edge.style, {
      left: `calc(${inset.Left - border(groupStyle, 'Left')}px + ${short('Left')})`,
      top: `calc(${inset.Top - border(groupStyle, 'Top')}px + ${short('Top')})`,
      width: `calc(${boxWidth - inset.Left - inset.Right}px - 2 * ${gap} - ${short('Left')} - ${short('Right')})`,
      height: `calc(${boxHeight - inset.Top - inset.Bottom}px - 2 * ${gap} - ${short('Top')} - ${short('Bottom')})`,
      borderWidth: sides.map((side) => (onClip[side] ? '0px' : width)).join(' '),
    });
  };

  // One frame coalesces a burst of changes; a window without frames, such as jsdom's, uses a timer.
  let cancelPending = null;
  function cancel() {
    cancelPending?.();
    cancelPending = null;
  }
  function schedule() {
    if (cancelPending) return;
    if (typeof view.requestAnimationFrame === 'function') {
      const frame = view.requestAnimationFrame(place);
      cancelPending = () => view.cancelAnimationFrame(frame);
    } else {
      const timer = view.setTimeout(place, 0);
      cancelPending = () => view.clearTimeout(timer);
    }
  }

  const mutationObserver = typeof view.MutationObserver === 'function' ? new view.MutationObserver((records) => {
    if (records.some((record) => !record.target.parentElement?.closest(`[${INTERNAL_ATTRIBUTE}]`) && !record.target.closest?.(`[${INTERNAL_ATTRIBUTE}]`))) schedule();
  }) : null;
  mutationObserver?.observe(root, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    // Focus, selection, whether the shared fill paints the selection, and what lays the members out.
    attributeFilter: ['data-muxui-state-focus-visible', 'aria-checked', 'aria-pressed', 'data-muxui-state-selected', READY_ATTRIBUTE, 'data-muxui-state-orientation', 'aria-orientation', 'dir', 'class', 'style'],
  });
  // An ancestor's direction mirrors the members without resizing anything.
  const stopAncestors = observeAncestorAttributes([root.parentElement].filter(Boolean), ['dir'], schedule);
  // Focus entering places the ring at once, and again a frame later, since an engine can match :focus-visible only
  // after the event; leaving waits for where focus lands.
  const onFocusIn = () => {
    place();
    schedule();
  };
  root.addEventListener('focusin', onFocusIn);
  root.addEventListener('focusout', schedule);
  root.addEventListener('scroll', schedule, { passive: true });
  view.addEventListener('resize', schedule);
  place();

  return () => {
    cancel();
    mutationObserver?.disconnect();
    resizeObserver?.disconnect();
    stopAncestors();
    root.removeEventListener('focusin', onFocusIn);
    root.removeEventListener('focusout', schedule);
    root.removeEventListener('scroll', schedule);
    view.removeEventListener('resize', schedule);
    layer.remove();
    root.removeAttribute(FOCUS_READY_ATTRIBUTE);
  };
}

export const ToggleButtonGroupMotion = /*#__PURE__*/ (() => {
  const component = function ToggleButtonGroupMotion({ children, selectionMode = 'single', disabled = false, rootRef }) {
    const useIsomorphicLayoutEffect = typeof window === 'undefined' ? React.useEffect : React.useLayoutEffect;
    const [root, setRootRef] = useRootRef(rootRef);

    useIsomorphicLayoutEffect(() => {
      if (disabled) return undefined;
      // The hover and focus layers join first so the selection observer never sees them arrive, and leave last.
      const stopHover = observeToggleButtonHover(root);
      const stopFocus = observeToggleButtonFocus(root);
      const stopSelection = observeToggleButtonSelection(root, selectionMode);
      return () => {
        stopSelection?.();
        stopFocus?.();
        stopHover?.();
      };
    }, [root, selectionMode, disabled]);

    return React.cloneElement(children, { ref: setRootRef });
  };
  component.displayName = 'ToggleButtonGroupMotion';
  return component;
})();
