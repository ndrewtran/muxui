import assert from 'node:assert/strict';
import test from 'node:test';
import { assertPinned, sweep } from './support/markdown-sweep.mjs';

// The four runs after a plain letter, with a space inside the formatting: the documents by fingerprint, and those that
// read back with a mark lost or changed and that Mux UI's Markdown renders without one of their bold, italic and links,
// with how many each holds. See the other sweep file for how a failure reads.
const PINNED = {
  'de, .': {
    documents: 'ceb2fb4d8dea5e54', lostCount: 40_597, misrenderedCount: 35_732,
    lost: '7Va7boNAECRKkc59ivxHFAr8N/kFSwiFLj/Af6R0SUlnu3IJpQsX4AKfHB4T3fnI8ThzJA6WrdwWeLU+za1WM3tjGDTc5N3Knx6mgTlxE2LlT/Gz8TJxS1qNZ8Hdapfw1Jy4JeFpuEtEWp2lKbFylMRHEYNFCmB7TOEDvAqgqP1uRZqhHaJaxyUQYB/iCoFL/912wGg1a6encOv9vhVNEF4VNUnaxoXARbdfSPttxvB+Ie23Py6Fq5zDMFxjLP7mGwuHJb3CeZ1G2cLdE5+2ZwHL79sP7OvEM3qgJH7B0nDHz1bBq/SA5q/m70X4O9b+FboANuBicGLz/nPhlnNO+0oXdsB10RCDHVAxzKlajmmfLjR/NX9vwT9IdVF7L5zYjh5XZF9JRFTNkOzZ08FSrguWynSh+Xub/sFT+QdP+IdU6h9Sxoee/etJ968n3b+p2L/pqPu33S+ELtCZgx1134tm6yd9FFQ8w9n8xV/iav/7v/evqt/afFv9Zsd+O7ogg3Ws/cP1+V/tH3CGLiRi4HPIfjuH69q/4Vqxf8O12L9Eun/JqP5hLP6O5R/auJGKZ9Gw/dszh+g0rpq/P5iDXBfyfr8A',
    misrendered: '7ZY/bsIwFMYtVWo3bsA9qjKYm3TsFZAqhIdWXMD36NjRIxtsjMDGwGAG0qhtktf8qeMXxwFVqqFW7clKflaevud87yOkWk806d8MZ4MeIQea9OUtueuxbEoTggA5ygGWxV0sAiCLBaRyAsWKAGB3X25BAMhyg4G0AKCbRUB1rHoaQw3Aiw0o3u6OsBogbnXQNagl1KZRLzTqbbEI8ExfVzo461uypfC+mGQA44fh+nNOrg+iUIkCLMrPI0COciA/JlI7i4Bwf78Bz/R1fH83z3UvNpGtbyXQ6pvBdvUt0uWY/gBWf4Buf6jaUj3dQt2AwdXHnGWvIkXAWD7OVFusLALOosPv+683+nrnvyE/hPzgs/+i37ScWfwtts03Pb64nm8mi4Bj/sCt/sCt/sC1P3Cn/mvWqxZVm0a964afmSwGPNPXlQ4h/4b8G/Lvv8m/bD+16MD2cci/F82/zvPDanlivq2WtT+0WARcOD/8/P6eKT/8dX1d6fAF',
  },
  'de ,.': {
    documents: '3efa8abfd38993c0', lostCount: 38_639, misrenderedCount: 32_834,
    lost: '7ZZNCsIwFITbA3gelx4pR0hwoXsXbsVd8Qhu9AziQR4UFaRmxD+ayAtWm4YEm1VW84ZhGL4suz1F01EFaAAXPN6p/mID413Q5GWG7nAPiKIEKr+6pt/NUosCi/sJn7qW38EB5fPEzzmsHjnc/K44v6IAXifa5uv0WzpPNMq3UQ4L68S7X3lmcjB1rRxMv5ZulYXo7xYQqu/vPYdxB/115Rtrf7eA3CXU3xD7m2uhUtrfXItxSvtr5uthf9kc/rm/QfaXEuMH6mh/ySc/yDWnGxk/yPmn/qLt/so521/ExQ+TencmbH/VT/zA5mv5Rdv9rfN16jbnBzYHa39Vz7+x7W9w/o10f538Sz3/psIPQfiXOuJfj/yQaznr+SEQP1Bi/EAd8QO15gd55PiBvuaHKw==',
    misrendered: '7ZZNTsMwFIQTcRluwJIFB3Jv4KhC8Z5Ft6i7qEdgQ8+AuAdISCChxINcK4mJX5yX5gcV2Zss+vX1dTIaT5LYc39bAhpA9YbT+QIq80xcwJzKPijWAdyv3bwC4vquQjk8l2T9uZt2X/vh816LAo8ofwHdfTtsz74L6LBpdDh8wPyw2eFA7SsKGIBkHeCP9c3e87P0bXSQ36QO7VxHB4/t0WEx/x4BkVyVLH0p9r/41/y3LdO/FNvn3/X1nebfIyBfmP6lWF8Hb9+uDiE/sHKnsDsMzSVZjr6pFhnXvzXLmNvZN/jeRuVvqsWWm7812/PeAvp6+86kb9i/A/oGdCDzl6FD7A+xP4zLXzVbf5BP1Fy6P1h27fw1d8BuKH/R3G8e65xAPsgd6V9Q+WBZxtxZ89fc3XmbJTnp36ztD13WAZj6OvvOqq83d4y+AR2c/B2lQ+y/sf+ul7+h/qti/120/6oL679qof6rpvXfphOkWj5w+0PNxv5wfn9QF9Yf1EL9QU3rD/Kzpz8oXwePdYAf',
  },
};

for (const text of ['e, .', 'e ,.']) {
  test(`every four-run paragraph d${text} writes a fixed point, renders as it reads, and loses the marks of the same documents`, () => {
    const { fingerprint, written, lost, misrendered, disagreeing } = sweep(text, { prefix: 'd' });
    const pinned = PINNED[`d${text}`];
    assert.equal(written.length, 45_056);
    assert.equal(fingerprint, pinned.documents, 'the sweep makes other documents or puts them in another order, so every document number may have moved: pin the sets again');
    assert.deepEqual(disagreeing, [], 'Markdown renders these other than as they read');
    assertPinned(`d${text}, lost`, lost, pinned.lost, written);
    assertPinned(`d${text}, misrendered`, misrendered, pinned.misrendered, written);
    assert.deepEqual([lost.length, misrendered.length], [pinned.lostCount, pinned.misrenderedCount]);
  });
}
