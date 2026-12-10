import assert from 'node:assert/strict';

// The warm-swap proof the PreviewTrigger tests share: a recorder that runs in the page, and the assertion that reads it.

/**
 * In-page source, for a fixture entry, that records which of the `<name>-card` elements are painted after each change to
 * the page: a card counts when it is in the page, has a box and is visible. It keeps one record per MutationObserver
 * delivery that changes the painted set. A frame paints the page as some task left it, and a delivery follows every
 * change a task makes, so the records are a superset of the states a frame can paint, however often frames come.
 * `window.resetPaints()` starts the records over from the page as it is.
 */
export function paintRecorder(names) {
  return `window.paints = [];
  const paintedCard = (name) => {
    const card = document.querySelector('.' + name + '-card');
    return Boolean(card && card.getClientRects().length > 0 && getComputedStyle(card).visibility === 'visible');
  };
  const recordPaint = () => {
    const cards = ${JSON.stringify(names)}.filter(paintedCard).join('+') || 'none';
    if (window.paints.at(-1) !== cards) window.paints.push(cards);
  };
  new MutationObserver(recordPaint).observe(document.body, { subtree: true, childList: true, attributes: true });
  window.resetPaints = () => {
    window.paints = [];
    recordPaint();
  };`;
}

/**
 * Asserts the records since the page last reset its paints and marks swap the cards in one step: no record holds two
 * cards, once the incoming card is painted the outgoing one never is again, and the outgoing card was never seen
 * exiting (no `<from> exiting` mark in `window.marks`), so it did not play an exit before the incoming card arrived.
 * The exiting check relies on React Aria ending an exit in the same commit when the element has no animations, so a
 * React Aria update that changes that must re-check it.
 */
export async function assertSwapPaints(page, from, to, message) {
  const { paints, marks } = await page.evaluate(() => ({
    paints: window.paints,
    marks: window.marks.map(([label, time]) => `${label}@${Math.round(time)}`),
  }));
  const both = paints.some((cards) => cards.split('+').length > 1);
  const arrived = paints.indexOf(to);
  const back = arrived >= 0 && paints.slice(arrived).some((cards) => cards.split('+').includes(from));
  const exited = marks.some((mark) => mark.startsWith(`${from} exiting@`));
  assert.ok(arrived >= 0 && !both && !back && !exited,
    `${message} (paint records ${paints.join(' > ')}; ${from} seen exiting ${exited}; marks ${marks.join(', ')})`);
}
