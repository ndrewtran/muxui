import assert from 'node:assert/strict';
import test from 'node:test';
import { runChild } from './support/child-process.mjs';

test('client effects discard stale source, language, mode, and unmount completions and keep failures plain', () => {
  const script = `
    import assert from 'node:assert/strict';
    import { registerHooks } from 'node:module';
    import React, { act } from 'react';
    import { createRoot } from 'react-dom/client';
    import { createDom } from './test/support/dom.mjs';
    globalThis.highlightCalls = [];
    registerHooks({ load(url, context, next) {
      if (!url.endsWith('/code-block-highlight.mjs')) return next(url, context);
      return { format: 'module', shortCircuit: true, source: 'export function highlightCodeDocuments(sources, language) { return new Promise((resolve) => globalThis.highlightCalls.push({sources, language, resolve})); }' };
    } });
    const { CodeBlock } = await import('./src/supplemental/code-block.ts');
    const { restore } = createDom();
    const root = createRoot(document.querySelector('#root'));
    const render = async (props) => act(async () => root.render(React.createElement(CodeBlock, props)));
    const state = () => document.querySelector('.muxui-code-block').dataset.muxuiHighlight;
    const resolve = async (index) => act(async () => highlightCalls[index].resolve(highlightCalls[index].sources.map((source) => source.split('\\n').map((text) => [{ text, role: 'link' }]))));
    try {
      await render({source: 'first', language: 'typescript'});
      await render({source: 'second', language: 'typescript'});
      await resolve(0);
      assert.equal(document.querySelector('code').textContent, 'second');
      assert.equal(document.querySelector('.muxui-code-block__token-link'), null);
      assert.equal(state(), 'pending', 'a result for earlier input does not settle the current one');
      await resolve(1);
      assert.equal(document.querySelector('.muxui-code-block__token-link').textContent, 'second');
      assert.equal(state(), 'highlighted');
      await render({source: 'second', language: 'python'});
      assert.equal(document.querySelector('.muxui-code-block__token-link'), null);
      await render({mode: 'diff', before: 'before', after: 'after', language: 'python'});
      await resolve(2);
      assert.equal(document.querySelector('.muxui-code-block__token-link'), null);
      await resolve(3);
      assert.deepEqual([...document.querySelectorAll('.muxui-code-block__token-link')].map((node) => node.textContent), ['before', 'after']);
      await render({source: 'failure', language: 'python'});
      await act(async () => highlightCalls[4].resolve(null));
      assert.equal(document.querySelector('code').textContent, 'failure');
      assert.equal(document.querySelector('.muxui-code-block__token-link'), null);
      assert.equal(state(), 'plain');
      await render({source: 'unmounted', language: 'python'});
      await act(async () => root.unmount());
      await resolve(5);
      assert.equal(document.querySelector('#root').textContent, '');
    } finally { restore(); }
  `;
  const result = runChild(process.execPath, ['--input-type=module', '--eval', script], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test('a failed Shiki load stays plain for the page and is not retried', () => {
  const script = `
    import assert from 'node:assert/strict';
    import { registerHooks } from 'node:module';
    let attempts = 0;
    registerHooks({ resolve(id, context, next) {
      if (id === 'shiki/core' && attempts++ === 0) throw new Error('Unavailable engine');
      return next(id, context);
    } });
    const { highlightCodeDocuments } = await import('./src/supplemental/code-block-highlight.mjs');
    assert.equal(await highlightCodeDocuments(['const x = 1;'], 'typescript'), null);
    assert.equal(await highlightCodeDocuments(['const x = 1;'], 'typescript'), null);
    assert.equal(attempts, 1);
  `;
  const result = runChild(process.execPath, ['--input-type=module', '--eval', script], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test('a WebAssembly load that fails in a test DOM leaves every later CodeBlock plain with no unhandled rejection', () => {
  // jsdom's Blob has no stream(), which Shiki's inlined WebAssembly needs to unpack.
  const script = `
    import assert from 'node:assert/strict';
    import { JSDOM } from 'jsdom';
    const unhandled = [];
    process.on('unhandledRejection', (reason) => unhandled.push(String(reason)));
    globalThis.Blob = new JSDOM().window.Blob;
    const { highlightCodeDocuments } = await import('./src/supplemental/code-block-highlight.mjs');
    for (let index = 0; index < 3; index++) {
      assert.equal(await highlightCodeDocuments(['const x = 1;'], 'typescript'), null);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(unhandled, []);
  `;
  const result = runChild(process.execPath, ['--input-type=module', '--eval', script], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});
