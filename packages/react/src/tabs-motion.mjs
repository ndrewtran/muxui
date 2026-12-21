import React from 'react';
import { animate } from 'motion/react';
import ChevronLeftIcon from 'lucide-react/dist/esm/icons/chevron-left.mjs';
import ChevronRightIcon from 'lucide-react/dist/esm/icons/chevron-right.mjs';
import ChevronUpIcon from 'lucide-react/dist/esm/icons/chevron-up.mjs';
import ChevronDownIcon from 'lucide-react/dist/esm/icons/chevron-down.mjs';
import { observeHoverLayer } from './hover-layer-motion.mjs';
import { layoutScale, sameGeometry } from './motion-geometry.mjs';
import { observeReducedMotion, resolvedMotionSpring, resolvedMotionTransition } from './motion.mjs';
import { IconButton } from './supplemental/icon-button.ts';
import { useMuxLabels } from './mux-labels.ts';

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? React.useEffect : React.useLayoutEffect;
// A Tabs tab, or a TabNav link: TabNav renders links in the Tabs structure, and the current one stands for the selected tab.
const TAB_SELECTOR = ':is([role="tab"], .muxui-tab-nav__link)';
const SELECTED_SELECTOR = ':is([role="tab"][aria-selected="true"], .muxui-tab-nav__link[aria-current="page"])';
const EDGE_SELECTOR = { before: ':is(.muxui-tabs__motion-edge--left, .muxui-tabs__motion-edge--before)', after: ':is(.muxui-tabs__motion-edge--right, .muxui-tabs__motion-edge--after)' };

function selectedTab(root) {
  const tab = root.querySelector(`.muxui-tabs__list ${SELECTED_SELECTOR}`)
    ?? root.querySelector(SELECTED_SELECTOR);
  if (!tab) return null;
  return { tab, label: tab.querySelector('.muxui-tabs__tab-label') ?? tab };
}

function sameEdges(previous, next) {
  return previous.overflow === next.overflow && previous.before === next.before && previous.after === next.after;
}

/** Whether the list has a box to measure; a list with no selected tab can still have one. */
function listMeasurable(root, host) {
  const list = root.querySelector('.muxui-tabs__list') ?? root.querySelector('[role="tablist"]');
  if (!list || !host) return false;
  const rect = list.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function readTarget(root, host, orientation, variant) {
  const list = root.querySelector('.muxui-tabs__list') ?? root.querySelector('[role="tablist"]');
  const selected = selectedTab(root);
  if (!list || !selected || !host) return null;
  const hostRect = host.getBoundingClientRect();
  const listRect = list.getBoundingClientRect();
  const targetRect = (variant === 'underline' ? selected.label : selected.tab).getBoundingClientRect();
  if (!listRect.width || !listRect.height || !targetRect.width || !targetRect.height) return null;
  const scale = layoutScale(host);
  const vertical = orientation === 'vertical' || list.getAttribute('aria-orientation') === 'vertical';
  const rtl = getComputedStyle(list).direction === 'rtl';
  if (variant !== 'underline') {
    return {
      left: (targetRect.left - hostRect.left) / scale.x,
      top: (targetRect.top - hostRect.top) / scale.y,
      width: targetRect.width / scale.x,
      height: targetRect.height / scale.y,
      tab: selected.tab,
      label: selected.label,
    };
  }
  // The mark sits on the current tab's own line, so a row that wraps marks the right one: on the list's border when that
  // line is the last (as in a row that does not wrap), otherwise on the tab's own edge, where the static mark is drawn.
  const tabRect = selected.tab.getBoundingClientRect();
  const tabRects = Array.from(list.querySelectorAll(TAB_SELECTOR), (tab) => tab.getBoundingClientRect()).filter(({ width, height }) => width && height);
  if (vertical) {
    const lastColumn = rtl
      ? tabRect.left <= Math.min(...tabRects.map(({ left }) => left)) + 1
      : tabRect.right >= Math.max(...tabRects.map(({ right }) => right)) - 1;
    const edge = rtl ? (lastColumn ? listRect.left : tabRect.left - 2 * scale.x) : (lastColumn ? listRect.right - 2 * scale.x : tabRect.right);
    return {
      left: (edge - hostRect.left) / scale.x,
      top: (targetRect.top - hostRect.top) / scale.y,
      width: 2,
      height: targetRect.height / scale.y,
      tab: selected.tab,
      label: selected.label,
    };
  }
  const lastLine = tabRect.bottom >= Math.max(...tabRects.map(({ bottom }) => bottom)) - 1;
  return {
    left: (targetRect.left - hostRect.left) / scale.x,
    top: ((lastLine ? listRect.bottom - 2 * scale.y : tabRect.bottom) - hostRect.top) / scale.y,
    width: targetRect.width / scale.x,
    height: 2,
    tab: selected.tab,
    label: selected.label,
  };
}

function geometryStyle(target) {
  if (!target) return { left: '0px', top: '0px', width: '0px', height: '0px' };
  return {
    left: `${target.left}px`,
    top: `${target.top}px`,
    width: `${target.width}px`,
    height: `${target.height}px`,
  };
}

function applyGeometry(node, target) {
  if (!node || !target) return;
  Object.assign(node.style, geometryStyle(target), { opacity: '1' });
}

function applyClip(foreground, geometry, radius) {
  if (!foreground || !geometry) return;
  const right = `calc(100% - ${geometry.left + geometry.width}px)`;
  const bottom = `calc(100% - ${geometry.top + geometry.height}px)`;
  const clip = `inset(${geometry.top}px ${right} ${bottom} ${geometry.left}px round ${radius})`;
  foreground.style.clipPath = clip;
  foreground.style.opacity = '1';
}

function readGeometry(node, fallback) {
  if (!node) return fallback;
  const values = ['left', 'top', 'width', 'height'].map((property) => Number.parseFloat(node.style[property]));
  return values.every(Number.isFinite)
    ? { left: values[0], top: values[1], width: values[2], height: values[3] }
    : fallback;
}

function interpolateGeometry(from, to, progress) {
  return {
    left: from.left + ((to.left - from.left) * progress),
    top: from.top + ((to.top - from.top) * progress),
    width: from.width + ((to.width - from.width) * progress),
    height: from.height + ((to.height - from.height) * progress),
  };
}

const COVER_PROPERTY = '--muxui-tabs-label-cover';
const round = (value) => Math.round(value * 100) / 100;

/**
 * Cuts the selected shape out of each tab's own label, so a label the shape covers paints once, as the foreground copy,
 * and the rest of it, outside a sliding shape, still shows. The hole is the shape in the label's own coordinates, with
 * the corners the foreground clip rounds to. The stylesheet applies the property, so forced colours, which hide the
 * foreground, keep the whole label.
 */
function coverLabels(boxes, geometry, radius) {
  const r = Math.max(0, Math.min(Number.parseFloat(radius) || 0, geometry.width / 2, geometry.height / 2));
  for (const box of boxes) {
    const overlaps = geometry.width > 0 && geometry.height > 0
      && geometry.left < box.left + box.width && geometry.left + geometry.width > box.left
      && geometry.top < box.top + box.height && geometry.top + geometry.height > box.top;
    let cover = '';
    if (overlaps) {
      const [x, y, w, h, c] = [geometry.left - box.left, geometry.top - box.top, geometry.width, geometry.height, r].map(round);
      const arc = `A${c} ${c} 0 0 1`;
      cover = `path(evenodd, "M-99999 -99999H99999V99999H-99999Z`
        + `M${round(x + c)} ${y}H${round(x + w - c)}${arc} ${round(x + w)} ${round(y + c)}V${round(y + h - c)}`
        + `${arc} ${round(x + w - c)} ${round(y + h)}H${round(x + c)}${arc} ${x} ${round(y + h - c)}V${round(y + c)}${arc} ${round(x + c)} ${y}Z")`;
    }
    if (box.cover === cover) continue;
    box.cover = cover;
    if (cover) box.label.style.setProperty(COVER_PROPERTY, cover);
    else box.label.style.removeProperty(COVER_PROPERTY);
  }
}

function uncoverLabels(boxes) {
  for (const box of boxes) {
    box.label.style.removeProperty(COVER_PROPERTY);
    box.cover = '';
  }
}

function applyLayers(indicator, foreground, geometry, radius, boxes) {
  applyGeometry(indicator, geometry);
  applyClip(foreground, geometry, radius);
  if (foreground && geometry) coverLabels(boxes, geometry, radius);
}

// The label's type, copied property by property: the font shorthand reads as empty in Chromium under an inherited
// font-feature-settings or font-variation-settings, which would leave the copy at the inherited weight.
const TYPE_PROPERTIES = [
  'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontStretch', 'fontFeatureSettings', 'fontVariationSettings',
  'fontVariantCaps', 'fontVariantNumeric', 'fontVariantLigatures', 'fontVariantEastAsian', 'fontVariantAlternates',
  'fontVariantPosition', 'fontKerning', 'fontOpticalSizing', 'textTransform', 'letterSpacing', 'lineHeight',
];

/** Copies every label into the foreground layer and returns each label's box in the host's coordinates. */
function refreshForeground(foreground, list, host) {
  if (!foreground || !list || !host) return [];
  const hostRect = host.getBoundingClientRect();
  const scale = layoutScale(host);
  const labels = Array.from(list.querySelectorAll('.muxui-tabs__tab-label'), (label) => {
    const rect = label.getBoundingClientRect();
    const tab = label.closest(TAB_SELECTOR);
    const style = getComputedStyle(label);
    return {
      label,
      left: (rect.left - hostRect.left) / scale.x,
      top: (rect.top - hostRect.top) / scale.y,
      width: rect.width / scale.x,
      height: rect.height / scale.y,
      type: Object.fromEntries(TYPE_PROPERTIES.filter((property) => style[property]).map((property) => [property, style[property]])),
      opacity: tab ? getComputedStyle(tab).opacity : '1',
    };
  });
  foreground.replaceChildren(...labels.map(({ label, left, top, width, height, type, opacity }) => {
    const copy = label.cloneNode(true);
    copy.style.removeProperty(COVER_PROPERTY);
    copy.removeAttribute('id');
    for (const child of copy.querySelectorAll('[id]')) child.removeAttribute('id');
    copy.classList.add('muxui-tabs__motion-label');
    Object.assign(copy.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${width}px`,
      height: `${height}px`,
      ...type,
      opacity,
    });
    return copy;
  }));
  // A label already cut keeps its cover until the next shape geometry replaces it.
  return labels.map(({ label, left, top, width, height }) => ({ label, left, top, width, height, cover: label.style.getPropertyValue(COVER_PROPERTY) }));
}

/**
 * How far to scroll so `tab` clears the arrows. The arrows overlay the row's ends, and the viewport's scroll padding is
 * the room they take, so a tab revealed at either end lands beside an arrow rather than under it. Only an overflowing row
 * has scroll padding; at the row's start or end the scroll clamps, and that end has no arrow.
 */
function revealDelta(viewport, tab, orientation) {
  if (!viewport || !tab) return 0;
  const frame = viewport.getBoundingClientRect();
  const item = tab.getBoundingClientRect();
  const styles = getComputedStyle(viewport);
  // The boxes shrink with a scaled ancestor, and the scroll offset and padding do not.
  const scale = layoutScale(viewport)[orientation === 'vertical' ? 'y' : 'x'];
  const inset = 4 * scale;
  const before = ((orientation === 'vertical' ? parseFloat(styles.scrollPaddingTop) : parseFloat(styles.scrollPaddingLeft)) || 0) * scale;
  const after = ((orientation === 'vertical' ? parseFloat(styles.scrollPaddingBottom) : parseFloat(styles.scrollPaddingRight)) || 0) * scale;
  if (orientation === 'vertical') {
    return (item.top < frame.top + before + inset
      ? item.top - frame.top - before - inset
      : item.bottom > frame.bottom - after - inset
        ? item.bottom - frame.bottom + after + inset
        : 0) / scale;
  }
  return (item.left < frame.left + before + inset
    ? item.left - frame.left - before - inset
    : item.right > frame.right - after - inset
      ? item.right - frame.right + after + inset
      : 0) / scale;
}

/**
 * Mux-owned selected-tab shape, for Tabs and TabNav. RAC (or TabNav's `value`) owns tab state and ARIA updates; this
 * wrapper measures one local target and lets Motion interpolate its geometry.
 * Inverse-contrast labels live inside the moving shape, so the shape and its
 * mask cannot drift during a transition or while overflow content scrolls.
 */
export function TabsMotion({ children, orientation = 'horizontal', variant = 'underline', disabled = false }) {
  const labels = useMuxLabels();
  const [root, setRoot] = React.useState(null);
  const [edges, setEdges] = React.useState({ overflow: false, before: false, after: false });
  const [direction, setDirection] = React.useState('ltr');
  const [reduced, setReduced] = React.useState(false);
  const [ready, setReady] = React.useState(false);
  const targetRef = React.useRef(null);
  const edgesRef = React.useRef(edges);
  const directionRef = React.useRef(direction);
  const reducedRef = React.useRef(false);
  const readyRef = React.useRef(false);
  const indicatorRef = React.useRef(null);
  const hoverRef = React.useRef(null);
  const foregroundRef = React.useRef(null);
  const viewportRef = React.useRef(null);
  const contentRef = React.useRef(null);
  const observedLabelRef = React.useRef(null);
  const indicatorAnimationRef = React.useRef(null);
  const scrollAnimationRef = React.useRef(null);
  const scrollByRef = React.useRef(null);
  const pendingFocusRef = React.useRef(null);
  const instanceId = React.useId();
  edgesRef.current = edges;
  directionRef.current = direction;
  readyRef.current = ready;

  useIsomorphicLayoutEffect(() => {
    if (!root) return undefined;
    let active = true;
    let indicatorAnimationId = 0;
    const viewport = viewportRef.current;
    const host = contentRef.current ?? root;
    const list = root.querySelector('.muxui-tabs__list') ?? root.querySelector('[role="tablist"]');
    const indicator = indicatorRef.current;
    const hoverLayer = hoverRef.current;
    const foreground = foregroundRef.current;
    const scrollIsVertical = orientation === 'vertical';
    let indicatorRadius = '0px';
    // Each label's box in the host's coordinates, from the last foreground refresh, for the cut the shape makes in it.
    let labelBoxes = [];
    // The foreground copies rebuild at most once a frame: a sync that finds them already rebuilt this frame leaves the
    // rebuild to the next one, so a label that changes every frame clones the labels once a frame, not once a change.
    let refreshFrame = 0;
    let refreshPending = false;
    const refreshCopies = () => {
      if (variant === 'underline' || !active) return;
      if (refreshFrame) {
        refreshPending = true;
        return;
      }
      labelBoxes = refreshForeground(foreground, list, host);
      refreshFrame = requestAnimationFrame(() => {
        refreshFrame = 0;
        if (!refreshPending) return;
        refreshPending = false;
        refreshCopies();
        // The rebuilt labels take the cut where the shape is now.
        if (targetRef.current && foreground) coverLabels(labelBoxes, readGeometry(indicator, targetRef.current), indicatorRadius);
      });
    };
    let scrollTarget = null;
    let arrowScroll = null;
    // The first reveal places the row where it starts, so it jumps: there is no earlier position to move from.
    let revealed = false;

    const stopIndicatorAnimation = () => {
      indicatorAnimationId += 1;
      indicatorAnimationRef.current?.stop();
      indicatorAnimationRef.current = null;
    };
    const stopScrollAnimation = () => {
      const controls = scrollAnimationRef.current;
      // Clear first: stop() runs a final onUpdate that would otherwise scroll past the painted position.
      scrollAnimationRef.current = null;
      scrollTarget = null;
      controls?.stop();
    };
    const setScrollPosition = (position) => {
      if (!viewport) return;
      if (scrollIsVertical) viewport.scrollTop = position;
      else viewport.scrollLeft = position;
    };
    const scrollBounds = () => {
      if (!viewport) return { min: 0, max: 0 };
      const max = Math.max(0, scrollIsVertical
        ? viewport.scrollHeight - viewport.clientHeight
        : viewport.scrollWidth - viewport.clientWidth);
      if (scrollIsVertical || directionRef.current !== 'rtl') return { min: 0, max };
      return { min: -max, max: 0 };
    };
    const scrollTo = (position, immediate = false) => {
      if (!viewport) return;
      const bounds = scrollBounds();
      const target = Math.min(bounds.max, Math.max(bounds.min, position));
      const current = scrollIsVertical ? viewport.scrollTop : viewport.scrollLeft;
      stopScrollAnimation();
      if (Math.abs(target - current) < 0.5) return;
      if (immediate || reducedRef.current) {
        setScrollPosition(target);
        return;
      }
      const transition = resolvedMotionTransition(viewport, root, 'state', 'interaction')
        ?? resolvedMotionTransition(viewport, root, 'interaction', 'interaction');
      if (!transition) {
        setScrollPosition(target);
        return;
      }
      let controls = null;
      scrollTarget = target;
      controls = animate(current, target, {
        ...transition,
        onUpdate: (value) => {
          if (active && scrollAnimationRef.current === controls) setScrollPosition(value);
        },
        onComplete: () => {
          if (scrollAnimationRef.current === controls) {
            scrollAnimationRef.current = null;
            scrollTarget = null;
          }
        },
      });
      scrollAnimationRef.current = controls;
    };
    const scrollBy = (delta) => {
      if (!viewport) return;
      const current = scrollIsVertical ? viewport.scrollTop : viewport.scrollLeft;
      const amount = Math.max(1, (scrollIsVertical ? viewport.clientHeight : viewport.clientWidth) * 0.8);
      scrollTo(current + delta * amount);
      arrowScroll = delta < 0 ? 'before' : 'after';
    };
    scrollByRef.current = scrollBy;

    // An arrow whose scroll reaches its end hides under the pointer, and would leave the next click or tap on the tab
    // beneath, which selects it, or in TabNav navigates away. So that arrow, disabled, stays an invisible hit target that
    // takes no click (data-muxui-tabs-guard-before or -after, and hidden from assistive technology) for 500ms, restarted
    // by each press it takes, until the pointer leaves it or presses elsewhere. Only a scroll an arrow started arms it:
    // `arrowScroll` names that arrow's end until the scroll settles or other input takes over, so an end reached by the
    // keyboard, a wheel or a reveal leaves no guard.
    const doc = root.ownerDocument;
    const guards = {};
    const GUARD_MS = 500;
    const edgeOf = (end) => root.querySelector(`:scope > ${EDGE_SELECTOR[end]}`);
    const over = (end, x, y) => {
      const rect = edgeOf(end)?.getBoundingClientRect();
      return Boolean(rect) && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    };
    const onGuardPointer = (event) => {
      for (const end of Object.keys(guards)) {
        if (!over(end, event.clientX, event.clientY)) liftGuard(end);
        else if (event.type === 'pointerdown') restartGuard(end);
      }
    };
    const restartGuard = (end) => {
      clearTimeout(guards[end]);
      guards[end] = setTimeout(() => liftGuard(end), GUARD_MS);
    };
    const liftGuard = (end) => {
      if (!(end in guards)) return;
      clearTimeout(guards[end]);
      delete guards[end];
      root.removeAttribute(`data-muxui-tabs-guard-${end}`);
      edgeOf(end)?.removeAttribute('aria-hidden');
      if (Object.keys(guards).length) return;
      doc.removeEventListener('pointermove', onGuardPointer, true);
      doc.removeEventListener('pointerdown', onGuardPointer, true);
    };
    const guardEnd = (end) => {
      if (end in guards || !edgeOf(end)) return;
      restartGuard(end);
      root.setAttribute(`data-muxui-tabs-guard-${end}`, '');
      edgeOf(end).setAttribute('aria-hidden', 'true');
      doc.addEventListener('pointermove', onGuardPointer, true);
      doc.addEventListener('pointerdown', onGuardPointer, true);
    };

    const measureOverflow = () => {
      if (!viewport) return;
      const nextDirection = list && getComputedStyle(list).direction === 'rtl' ? 'rtl' : 'ltr';
      const maxScroll = scrollIsVertical ? viewport.scrollHeight - viewport.clientHeight : viewport.scrollWidth - viewport.clientWidth;
      const next = scrollIsVertical
        ? {
          overflow: maxScroll > 1,
          before: viewport.scrollTop > 1,
          after: viewport.scrollTop < maxScroll - 1,
        }
        : {
          overflow: maxScroll > 1,
          before: nextDirection === 'rtl' ? viewport.scrollLeft > -maxScroll + 1 : viewport.scrollLeft > 1,
          after: nextDirection === 'rtl' ? viewport.scrollLeft < -1 : viewport.scrollLeft < maxScroll - 1,
        };
      root.toggleAttribute('data-muxui-tabs-overflow', next.overflow);
      // Each end shows its arrow and clips the tabs under it only while the row can scroll that way. The ends are physical:
      // before is left (or top), after is right (or bottom), in either direction.
      root.toggleAttribute('data-muxui-tabs-scroll-before', next.overflow && next.before);
      root.toggleAttribute('data-muxui-tabs-scroll-after', next.overflow && next.after);
      // A focused arrow hides once its end is reached, so focus moves to the other arrow rather than dropping to the page.
      const focused = ['before', 'after'].find((end) => root.ownerDocument.activeElement === root.querySelector(`:scope > ${EDGE_SELECTOR[end]}`));
      const other = focused === 'before' ? 'after' : 'before';
      if (focused && !next[focused] && next.overflow && next[other]) pendingFocusRef.current = other;
      for (const end of ['before', 'after']) {
        if (!next.overflow || next[end]) liftGuard(end);
        else if (arrowScroll === end && edgesRef.current.overflow && edgesRef.current[end]) guardEnd(end);
      }
      // The arrow's scroll has settled once no animation runs, so later scrolls reaching an end leave no guard.
      if (!scrollAnimationRef.current) arrowScroll = null;
      root.setAttribute('data-muxui-tabs-direction', nextDirection);
      if (!sameEdges(edgesRef.current, next)) {
        edgesRef.current = next;
        setEdges(next);
      }
      if (nextDirection !== directionRef.current) {
        directionRef.current = nextDirection;
        setDirection(nextDirection);
      }
    };

    const sync = (immediate = false, shouldReveal = false) => {
      if (!active) return;
      measureOverflow();
      const next = readTarget(root, host, orientation, variant);
      // A list hidden for a moment (display: none while a route loads) keeps its last measured target and stays ready,
      // so once it shows again the indicator slides from there to the tab selected meanwhile.
      if (!next && indicator && targetRef.current && !listMeasurable(root, host)) return;
      if (!next || !indicator) {
        targetRef.current = null;
        stopIndicatorAnimation();
        if (indicator) Object.assign(indicator.style, geometryStyle(null), { opacity: '0' });
        if (foreground) Object.assign(foreground.style, { opacity: '0', clipPath: 'inset(100%)' });
        uncoverLabels(labelBoxes);
        // A list that measures but has nothing selected stays ready, so the hover layer keeps working and the
        // indicator, hidden meanwhile, appears on the next selected tab. Only a list that cannot be measured is not ready.
        const nextReady = Boolean(indicator) && listMeasurable(root, host) && !selectedTab(root);
        if (readyRef.current !== nextReady) {
          readyRef.current = nextReady;
          setReady(nextReady);
        }
        return;
      }
      if (shouldReveal && variant === 'overflow') {
        const delta = revealDelta(viewport, next.tab, orientation);
        if (delta) {
          const current = scrollIsVertical ? viewport?.scrollTop ?? 0 : viewport?.scrollLeft ?? 0;
          scrollTo(current + delta, !revealed);
        }
        revealed = true;
      }
      const previous = targetRef.current;
      const changed = !previous || !sameGeometry(previous, next);
      targetRef.current = next;
      if (observedLabelRef.current !== next.label) {
        if (observedLabelRef.current) labelResizeObserver?.unobserve(observedLabelRef.current);
        labelResizeObserver?.observe(next.label);
        observedLabelRef.current = next.label;
      }
      // Every sync refreshes the copies, even when the tab's box is the same, since the shape cuts the label away and its
      // copy is the text that shows.
      refreshCopies();
      // A refresh that finds the same target leaves a running slide to reach it; several observers report one reveal.
      if (!changed && readyRef.current && indicatorAnimationRef.current) return;

      indicatorRadius = getComputedStyle(indicator).borderTopLeftRadius;
      const from = readGeometry(indicator, previous ?? next);
      stopIndicatorAnimation();
      // A layout sync places the indicator at once, unless the selected tab itself changed since the last measure, as
      // when the selection moved while the list was hidden.
      const moved = Boolean(previous) && previous.tab !== next.tab;
      const transition = (!immediate || moved) && previous && changed && !reducedRef.current
        ? resolvedMotionSpring(indicator, next.tab, 'state', 'interaction')
        : null;
      if (!transition) {
        applyLayers(indicator, foreground, next, indicatorRadius, labelBoxes);
      } else {
        const animationId = indicatorAnimationId + 1;
        indicatorAnimationId = animationId;
        let controls = null;
        controls = animate(0, 1, {
          ...transition,
          onUpdate: (progress) => {
            if (active && indicatorAnimationId === animationId) {
              applyLayers(indicator, foreground, interpolateGeometry(from, next, progress), indicatorRadius, labelBoxes);
            }
          },
          onComplete: () => {
            if (indicatorAnimationRef.current === controls) indicatorAnimationRef.current = null;
          },
        });
        indicatorAnimationRef.current = controls;
        controls.then?.(() => {
          if (indicatorAnimationRef.current === controls) indicatorAnimationRef.current = null;
        });
      }
      if (!readyRef.current) {
        readyRef.current = true;
        setReady(true);
      }
    };

    const onScroll = () => measureOverflow();
    const onResize = () => sync(true, true);
    const onFocusIn = (event) => {
      arrowScroll = null;
      const tab = event.target instanceof Element ? event.target.closest(TAB_SELECTOR) : null;
      if (!tab || !viewport || variant !== 'overflow') return;
      const delta = revealDelta(viewport, tab, orientation);
      if (delta) scrollTo((scrollIsVertical ? viewport.scrollTop : viewport.scrollLeft) + delta);
    };
    const onPointerDown = () => { arrowScroll = null; stopScrollAnimation(); };
    const onWheel = () => { arrowScroll = null; stopScrollAnimation(); };
    const onTouchStart = () => { arrowScroll = null; stopScrollAnimation(); };
    // Captured, so a key that activates an arrow clears an earlier arrow's scroll before starting its own.
    const onKeyDown = () => { arrowScroll = null; };
    // A text selection over a label drops the cut, so the selection highlight on the label shows; the copy is inert and
    // takes none. Find in page cannot be seen this way, so a match in the selected filled label shows no highlight.
    const onSelectionChange = () => {
      const selection = doc.getSelection();
      const selecting = Boolean(selection && !selection.isCollapsed && list)
        && Array.from(list.querySelectorAll('.muxui-tabs__tab-label')).some((label) => selection.containsNode(label, true));
      root.toggleAttribute('data-muxui-tabs-selecting', selecting);
    };

    // Observing a new label also queues an initial callback. Unchanged geometry
    // must leave the selection animation running.
    const labelResizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => sync(true, false));
    const disconnectReduced = observeReducedMotion(root, null, (nextReduced) => {
      reducedRef.current = nextReduced;
      setReduced(nextReduced);
      root.toggleAttribute('data-muxui-tabs-reduced', nextReduced);
      if (nextReduced) {
        const destination = scrollTarget;
        stopIndicatorAnimation();
        stopScrollAnimation();
        if (destination !== null) scrollTo(destination, true);
        const target = targetRef.current;
        if (target && indicator) applyLayers(indicator, foreground, target, indicatorRadius, labelBoxes);
      }
      sync(true, false);
    });
    // Selection, disabled state and direction anywhere in the list, and any change inside a label, since its copy must
    // follow it (a Badge's variant, say). A tab's own state attributes (hover, press, focus) and the cut this code writes
    // on each label's style are not changes to the copy.
    const SYNC_ATTRIBUTES = new Set(['aria-selected', 'aria-current', 'data-muxui-state-selected', 'data-muxui-state-disabled', 'disabled', 'dir']);
    const relevant = ({ type, target, attributeName }) => type !== 'attributes'
      || SYNC_ATTRIBUTES.has(attributeName)
      || (target instanceof Element && !(attributeName === 'style' && target.matches('.muxui-tabs__tab-label')) && Boolean(target.closest('.muxui-tabs__tab-label')));
    const mutationObserver = typeof MutationObserver === 'undefined' ? null : new MutationObserver((records) => {
      if (!records.some(relevant)) return;
      sync(records.some(({ attributeName }) => attributeName === 'dir'), true);
    });
    mutationObserver?.observe(list ?? root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
    for (let ancestor = root; ancestor; ancestor = ancestor.parentElement) {
      mutationObserver?.observe(ancestor, { attributes: true, attributeFilter: ['dir'] });
    }
    const resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => sync(true, true));
    resizeObserver?.observe(root);
    if (list) resizeObserver?.observe(list);
    if (viewport) resizeObserver?.observe(viewport);
    viewport?.addEventListener('scroll', onScroll, { passive: true });
    viewport?.addEventListener('focusin', onFocusIn);
    root.addEventListener('pointerdown', onPointerDown, { passive: true });
    viewport?.addEventListener('wheel', onWheel, { passive: true });
    viewport?.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('resize', onResize);
    root.addEventListener('keydown', onKeyDown, { capture: true });
    if (variant !== 'underline') doc.addEventListener('selectionchange', onSelectionChange);
    sync(true, true);
    // The layer rides under the selected shape, so it crosses the selected tab on its way between tabs.
    const stopHover = hoverLayer
      ? observeHoverLayer({ root, host, layer: hoverLayer, items: () => [...root.querySelectorAll(TAB_SELECTOR)] })
      : undefined;

    return () => {
      active = false;
      stopHover?.();
      stopIndicatorAnimation();
      stopScrollAnimation();
      scrollByRef.current = null;
      mutationObserver?.disconnect();
      resizeObserver?.disconnect();
      labelResizeObserver?.disconnect();
      uncoverLabels(labelBoxes);
      disconnectReduced();
      viewport?.removeEventListener('scroll', onScroll);
      viewport?.removeEventListener('focusin', onFocusIn);
      root.removeEventListener('pointerdown', onPointerDown);
      viewport?.removeEventListener('wheel', onWheel);
      viewport?.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('resize', onResize);
      root.removeEventListener('keydown', onKeyDown, { capture: true });
      doc.removeEventListener('selectionchange', onSelectionChange);
      cancelAnimationFrame(refreshFrame);
      root.removeAttribute('data-muxui-tabs-selecting');
      liftGuard('before');
      liftGuard('after');
      root.removeAttribute('data-muxui-tabs-reduced');
      root.removeAttribute('data-muxui-tabs-overflow');
      root.removeAttribute('data-muxui-tabs-scroll-before');
      root.removeAttribute('data-muxui-tabs-scroll-after');
      root.removeAttribute('data-muxui-tabs-direction');
      targetRef.current = null;
      observedLabelRef.current = null;
      readyRef.current = false;
    };
  }, [orientation, root, variant]);

  // The arrow that takes focus from a hidden one is enabled by the render that hides the other, so it is focused after it.
  useIsomorphicLayoutEffect(() => {
    const end = pendingFocusRef.current;
    pendingFocusRef.current = null;
    if (end) root?.querySelector(`:scope > ${EDGE_SELECTOR[end]}`)?.focus();
  }, [edges, root]);

  const beforeButton = variant === 'overflow' && edges.overflow
    ? React.createElement(IconButton, {
      type: 'button',
      className: `muxui-tabs__motion-edge muxui-tabs__motion-edge--${orientation === 'vertical' ? 'before' : 'left'}`,
      'aria-label': orientation === 'vertical' ? labels.tabsScrollUp : labels.tabsScrollLeft,
      'aria-controls': `${instanceId}-viewport`,
      'aria-disabled': disabled || !edges.before || undefined,
      disabled: disabled || !edges.before,
      onActivate: () => scrollByRef.current?.(-1),
    }, React.createElement(orientation === 'vertical' ? ChevronUpIcon : ChevronLeftIcon, { className: 'muxui-tabs__scroll-icon', 'aria-hidden': 'true', focusable: 'false', size: 16 }))
    : null;
  const afterButton = variant === 'overflow' && edges.overflow
    ? React.createElement(IconButton, {
      type: 'button',
      className: `muxui-tabs__motion-edge muxui-tabs__motion-edge--${orientation === 'vertical' ? 'after' : 'right'}`,
      'aria-label': orientation === 'vertical' ? labels.tabsScrollDown : labels.tabsScrollRight,
      'aria-controls': `${instanceId}-viewport`,
      'aria-disabled': disabled || !edges.after || undefined,
      disabled: disabled || !edges.after,
      onActivate: () => scrollByRef.current?.(1),
    }, React.createElement(orientation === 'vertical' ? ChevronDownIcon : ChevronRightIcon, { className: 'muxui-tabs__scroll-icon', 'aria-hidden': 'true', focusable: 'false', size: 16 }))
    : null;

  const hover = React.createElement('span', {
    ref: hoverRef,
    className: 'muxui-tabs__hover',
    'aria-hidden': 'true',
  });
  const indicator = React.createElement('span', {
    ref: indicatorRef,
    className: 'muxui-tabs__motion-underline',
    'data-muxui-tabs-underline': 'true',
    'aria-hidden': 'true',
    style: { opacity: 0 },
  });
  const foreground = variant === 'underline' ? null : React.createElement('span', {
    ref: foregroundRef,
    className: 'muxui-tabs__motion-foreground',
    'aria-hidden': true,
    inert: true,
    style: { opacity: 0 },
  });
  const content = variant === 'overflow'
    ? React.createElement('div', { ref: viewportRef, id: `${instanceId}-viewport`, className: 'muxui-tabs__motion-overflow-viewport' },
      React.createElement('div', { ref: contentRef, className: 'muxui-tabs__motion-overflow-content' }, children, hover, indicator, foreground))
    : React.createElement(React.Fragment, null, children, hover, indicator, foreground);

  return React.createElement('div', {
    ref: setRoot,
    className: 'muxui-tabs__motion',
    'data-muxui-state-orientation': orientation,
    'data-muxui-tabs-variant': variant,
    'data-muxui-tabs-overflow': edges.overflow || undefined,
    'data-muxui-tabs-scroll-before': (edges.overflow && edges.before) || undefined,
    'data-muxui-tabs-scroll-after': (edges.overflow && edges.after) || undefined,
    'data-muxui-tabs-direction': direction,
    'data-muxui-tabs-ready': ready ? '' : undefined,
    'data-muxui-tabs-reduced': reduced ? '' : undefined,
  }, beforeButton, content, afterButton);
}
