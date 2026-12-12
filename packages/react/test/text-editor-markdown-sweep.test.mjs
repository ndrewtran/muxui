import assert from 'node:assert/strict';
import test from 'node:test';
import { assertPinned, encodeDocuments, sweep } from './support/markdown-sweep.mjs';

// The documents of each sweep that read back with a mark lost or changed, and that Mux UI's Markdown renders without
// one of their bold, italic and links: 7,272 and 6,676 of `abcd`, and 27,782 and 22,008 of `a,cd` with or without text
// around it. Where Markdown cannot open or close a mark beside a letter or punctuation, the writer drops it. A failure
// names the documents that joined or left a set, and the set to pin if the change is wanted.
const PINNED = {
  'abcd': {
    lost: 'Y2AAgYa+8j2PGUgA9+8/M9u+82xuXvFs7EwGksx1YAGRLgwMsuxwMexMksztAKvlYKC2uQwEDMNlrgMLgwAj3GVQJg5zIUECYvZjM/f/v+/7//99///////bd11dm1e6OvruqzCCzP37CTCHmrnY4k2Bid7pl8z0MHTNBaffRg6izMWafm/fAQf1+/r/v6nq3kFuLiTPEx9vuJLyaPolv/x1IcpcRPnLPtLTL0aipTzeRtPvAJtLk3TmQhNzwQ04Cs11UWCCGwZj4gxfpEKXLuWvII3Sg+Bo+h325kLbyvf///tOSrv6/39wc7z+/+/72Jmj5eRo+qWyuf3Yyt/R9Duafge1udChKZREO5p+R1T6JaIdBe8tUtfcfprnCwA=',
    misrendered: 'Y2CAgJI9jxlIAgfMGDf4MuQUz75//5nZ9p1nc/NQmAwkmevAAiJdUMRk2bExIaChr5wYczvAajlwGoZhLhnhQIp7HVgYBBjhLoMycRgGCRIQsx+7uQf2M37IZ/jz/z8Dw4G1DAXaDHdehW3fdXVtXunq6LuvwgiK7t8PF0Vi/v/3ff//v+//////H0kbQSZ2w+hgLrZ4U2Cid/olMz1Qahi90y9qzhJo5CDKMFzpFxwBNf9/U9W9t++Ao/B9PWnmEgxfKpkLyfPEpwdcSRl7osVIv7RKZ0PUXEj560KUuYjydyimM6qai5FoqVHujJa/A+xeGpS/LjRJv+AGHIXmuigwwQ2DMXGGL1KhS5fyV5BG5aTgMC7XR1L5SyAfgxv0f/59J7EfAOk+/L7//z+4ZV7/H4U5Wv4OwfJ3cKfffmzlLzRN3v//7zsp/ULsiRYj/Y62f0fLXwrNhQ5NoSTa0fQ7otIvEe0oeG+Ruub20zxfAAA=',
  },
  'a,cd': {
    lost: '7ZexasMwEIYvdOjmJ7DzGKU0S59CS54hKaEt6ZRLXyAvkEcwmQNdNGYKdMnYauuQRXQophj7iiTbEUZgaAMl7Wn6EXf/nY4PcwZojlJvmZTb0QyXisoLKbf65tbIbP1ZjMZOmltEJ6moYo2sY41EXB5sITm/3gwigLsYjurr9ZvoS7iK5oszgKP6ev0m+mHTe57YgB/PIdyvKTGI5otpDJ2+66fdanyfDl/2QsqdRkyHRSmISBJpolzZlI/cBJA9mojsLVJexbqTq0aS8nyJMpOGLm01w1SpvQj7Vul4KGFiw75ev2Ff98RUUSm8fj3fWlIpgPk9SX475xvu15Z4nVSx35lv5xxciff6bd1z6D+2fL05eP16vrWcxsD8Mr+/wW+/15oD88v8nub3l/llfv8tv+F93fsPsOt3Qdis+e19PfwfwPwyv8wv88v8Mr/M79/l9ws=',
    misrendered: '7ZexSgNBEIZHLNLlCXJ5gfQipvEprskzRAUVrW7jC+QF7hGOqwWbSWeVMp0yXYo0W6bQ29FTOEadsCFo8GC2PL4Z5n4+lh2A5hAt14jzceZy4nCEOPfnlzkIgEMNeOdynRWAKEs6p4/DLsBVD6J9dVbvK2ZI/DGcdCfTQ4DovIKN9v2rHPR5E3/7DkymN70NrAAAZiVcDOBplSadmR9mA3gNKTMjs2d+IQHwx/HMTDorgPuHRXl2XYye67J1/dUxE3JVZq4gWqVfgKZMZ/W+iAvvXDGqQqr3Ra5qgDhsYAUA5m9L/W1tvt//rX+3fQ6frJ6D+Wv+7s3f/sH2OfxgzV/z9//cv7+Vg/lr/rbQ3+aZT7RkZD8O9XM8sgforADMX/N3H/7q+6ZwMrpvmr/mr/lr/pq/u+TwBg==',
  },
  'x a,cd y': {
    lost: '7ZexasMwEIYvdOjmJ7DzGKU0S59CS54hKaEt6ZRLXyAvkEcwmQNdNGYKdMnYauuQRXQophj7iiTbEUZgaAMl7Wn6EXf/nY4PcwZojlJvmZTb0QyXisoLKbf65tbIbP1ZjMZOmltEJ6moYo2sY41EXB5sITm/3gwigLsYjurr9ZvoS7iK5oszgKP6ev0m+mHTe57YgB/PIdyvKTGI5otpDJ2+66fdanyfDl/2QsqdRkyHRSmISBJpolzZlI/cBJA9mojsLVJexbqTq0aS8nyJMpOGLm01w1SpvQj7Vul4KGFiw75ev2Ff98RUUSm8fj3fWlIpgPk9SX475xvu15Z4nVSx35lv5xxciff6bd1z6D+2fL05eP16vrWcxsD8Mr+/wW+/15oD88v8nub3l/llfv8tv+F93fsPsOt3Qdis+e19PfwfwPwyv8wv88v8Mr/M79/l9ws=',
    misrendered: '7ZexSgNBEIZHLNLlCXJ5gfQipvEprskzRAUVrW7jC+QF7hGOqwWbSWeVMp0yXYo0W6bQ29FTOEadsCFo8GC2PL4Z5n4+lh2A5hAt14jzceZy4nCEOPfnlzkIgEMNeOdynRWAKEs6p4/DLsBVD6J9dVbvK2ZI/DGcdCfTQ4DovIKN9v2rHPR5E3/7DkymN70NrAAAZiVcDOBplSadmR9mA3gNKTMjs2d+IQHwx/HMTDorgPuHRXl2XYye67J1/dUxE3JVZq4gWqVfgKZMZ/W+iAvvXDGqQqr3Ra5qgDhsYAUA5m9L/W1tvt//rX+3fQ6frJ6D+Wv+7s3f/sH2OfxgzV/z9//cv7+Vg/lr/rbQ3+aZT7RkZD8O9XM8sgforADMX/N3H/7q+6ZwMrpvmr/mr/lr/pq/u+TwBg==',
  },
};

for (const [label, text, around] of [['abcd', 'abcd', false], ['a,cd', 'a,cd', false], ['x a,cd y', 'a,cd', true]]) {
  test(`every four-run paragraph ${label} writes a fixed point, renders as it reads, and loses the marks of the same documents`, () => {
    const { written, lost, misrendered, disagreeing } = sweep(text, { around });
    assert.equal(written.length, 45_056);
    assert.deepEqual(disagreeing, [], 'Markdown renders these other than as they read');
    assertPinned(`${label}, lost`, lost, PINNED[label].lost, written);
    assertPinned(`${label}, misrendered`, misrendered, PINNED[label].misrendered, written);
  });
}

test('a pinned set fails on a document that joins or leaves it, and on a swap', () => {
  const written = ['a', 'b', 'c'];
  assertPinned('same', [0, 2], encodeDocuments([0, 2], 3), written);
  assert.throws(() => assertPinned('joined', [0, 1, 2], encodeDocuments([0, 2], 3), written), /1 documents joined \(#1 b\) and 0 left/u);
  assert.throws(() => assertPinned('left', [0], encodeDocuments([0, 2], 3), written), /0 documents joined \(\) and 1 left \(#2 c\)/u);
  assert.throws(() => assertPinned('swapped', [0, 1], encodeDocuments([0, 2], 3), written), /1 documents joined \(#1 b\) and 1 left \(#2 c\)/u);
});
