import assert from 'node:assert/strict';
import test from 'node:test';
import { contrastRatio, cssColor, customForeground, customSurface, parseCustomColor } from '../src/supplemental/custom-color.ts';

const WHITE = [255, 255, 255];
const BLACK = [0, 0, 0];
const laidOver = (under, over, part) => under.map((channel, index) => channel * (1 - part) + over[index] * part);

test('a custom colour is read from an opaque hex or rgb() value, and from nothing else', () => {
  for (const [input, expected] of [
    ['#fff', WHITE], ['#1a2B3c', [26, 43, 60]], [' rgb(1, 2, 3) ', [1, 2, 3]], ['rgb(1 2 3)', [1, 2, 3]], ['rgba(1, 2, 3, 1)', [1, 2, 3]], ['rgb(1 2 3 / 100%)', [1, 2, 3]],
  ]) assert.deepEqual(parseCustomColor(input), expected, input);
  for (const input of ['', 'red', '#ff', '#ffff', '#12345678', 'rgb(256 0 0)', 'rgb(1 2 3 / 50%)', 'rgba(1, 2, 3, 0.9)', 'hsl(0 0% 0%)', 'var(--brand)']) assert.equal(parseCustomColor(input), null, input);
  assert.equal(cssColor([1, 2, 3]), 'rgb(1 2 3)');
});

test('the colours beside white, black, a mid grey and a saturated fill', () => {
  assert.deepEqual(customSurface(WHITE), { foreground: BLACK, faint: [77, 77, 77], hover: WHITE, pressed: WHITE, cover: 0.56 });
  assert.deepEqual(customSurface(BLACK), { foreground: WHITE, faint: [179, 179, 179], hover: BLACK, pressed: BLACK, cover: 0.56 });
  // Black reads best on this grey, at 4.69:1, which leaves no room for a fainter line or for a picture under the words.
  assert.deepEqual(customSurface([119, 119, 119]), { foreground: BLACK, faint: BLACK, hover: [141, 141, 141], pressed: [157, 157, 157], cover: 1 });
  assert.deepEqual(customSurface([52, 61, 120]), { foreground: WHITE, faint: [194, 197, 215], hover: [44, 51, 101], pressed: [37, 44, 86], cover: 0.73 });
});

test('every derived text and fill keeps at least 4.5:1, over any picture', () => {
  const steps = [0, 51, 102, 153, 204, 255];
  for (const r of steps) for (const g of steps) for (const b of steps) {
    const fill = [r, g, b];
    const { foreground, faint, hover, pressed, cover } = customSurface(fill);
    const label = (what) => `${what} on ${fill}`;
    assert.equal(customForeground(fill), foreground[0] === 255 ? '#ffffff' : '#000000');
    const own = contrastRatio(foreground, fill);
    assert.ok(own >= 4.58, label('text'));
    // The faint line stops at 4.6:1, or is the text itself where the text has no more than that.
    assert.ok(contrastRatio(faint, fill) >= Math.min(4.6, own), label('faint text'));
    for (const state of [hover, pressed]) {
      assert.ok(contrastRatio(foreground, state) >= own, label('text, hovered or pressed'));
      assert.ok(contrastRatio(faint, state) >= contrastRatio(faint, fill), label('faint text, hovered or pressed'));
    }
    assert.ok(cover >= 0.56 && cover <= 1, label('scrim'));
    for (const picture of [WHITE, BLACK]) assert.ok(contrastRatio(foreground, laidOver(picture, fill, cover)) >= 4.58, label('text over a picture'));
  }
});
