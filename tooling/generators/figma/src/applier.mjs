/*
 * The Figma Plugin API applier, assembled per job. Each `applier-*.mjs`
 * module is one function whose body is a slice of a single applier function:
 * a job joins the bodies of the modules it needs, in order, into
 * `async function apply(figma, payload)` returning `summary`, and minifies the
 * result. Only the source text is used; the module functions are never
 * called, and their references to each other's names resolve once joined.
 * The joined bodies run inside `run`, so `apply` can release the run lock
 * core takes (`release`) however the run ends.
 */
import { minifySync } from 'vite';
import { applierBind } from './applier-bind.mjs';
import { applierCore } from './applier-core.mjs';
import { applierGlyphs } from './applier-glyphs.mjs';
import { applierLayout } from './applier-layout.mjs';
import { applierNodes } from './applier-nodes.mjs';
import { applierPreview } from './applier-preview.mjs';
import { applierProperties } from './applier-properties.mjs';

/** The modules of each job, in run order. Properties precede nodes, which call them. */
export const APPLIER_JOBS = Object.freeze({
  glyphs: [applierCore, applierBind, applierGlyphs],
  variants: [applierCore, applierBind, applierNodes],
  'variants+properties': [applierCore, applierBind, applierProperties, applierNodes],
  layout: [applierCore, applierLayout],
  preview: [applierCore, applierBind, applierPreview],
});

const bodyOf = (fn) => {
  const text = fn.toString();
  return text.slice(text.indexOf('{') + 1, text.lastIndexOf('}'));
};

const cache = new Map();

/**
 * Minified source declaring `apply(figma, payload)` for a job. The compress
 * target keeps the minifier from writing syntax newer than the sources use.
 */
export function applierCode(job) {
  if (!cache.has(job)) {
    const modules = APPLIER_JOBS[job];
    if (!modules) throw new Error(`MUXUI_FIGMA_COMPONENTS_JOB: unknown applier job ${job}`);
    const body = modules.map(bodyOf).join('\n');
    const source = `async function apply(figma, payload) {\nvar release = null;\nasync function run() {\n${body}\nreturn summary;\n}\ntry {\nreturn await run();\n} finally {\nif (release) release();\n}\n}\n`;
    const { code, errors } = minifySync('applier.js', source, { compress: { target: 'es2017' }, mangle: true });
    if (errors.length) throw new Error(`MUXUI_FIGMA_COMPONENTS_MINIFY: ${job}: ${errors.map(({ message }) => message).join('; ')}`);
    cache.set(job, code.trim());
  }
  return cache.get(job);
}
