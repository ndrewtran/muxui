import { readdirSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import storybook from 'storybook/package.json' with { type: 'json' };

const previewRoot = fileURLToPath(new URL('dist/preview/', import.meta.resolve('storybook/package.json')));
const normalize = (id) => id.replaceAll('\\', '/').split('?')[0];
const isPreviewRuntime = (id) => normalize(id).endsWith('/storybook/dist/preview/runtime.js');

/** The preview runtime chunk that draws the measure overlay. Its file name is a build hash, so find it by its palette. */
export function measurePaletteChunk() {
  const chunks = readdirSync(`${previewRoot}_chunks`)
    .filter((name) => name.endsWith('.js'))
    .map((name) => `${previewRoot}_chunks/${name}`)
    .filter((path) => readFileSync(path, 'utf8').includes('margin: "#f6b26b"'));
  if (chunks.length !== 1) throw new Error(`Storybook measure palette moved: expected one runtime chunk, found ${chunks.length}`);
  return chunks[0];
}

// Storybook has no measure palette API. Adapt only its two canvas palettes at
// build time, and fail on source drift instead of emitting stock colours.
// Getters resolve the active Mux scheme on every canvas draw.
export function projectMeasurePalette(source) {
  let result = source;
  for (const [original, role] of [
    ['#f6b26b', 'measure-margin'], ['#ffe599', 'measure-border'],
    ['#93c47d', 'measure-padding'], ['#6fa8dc', 'measure-content'],
    ['#232020', 'content-strong'],
    ['#f6b26ba8', 'measure-margin'], ['#ffe599a8', 'measure-border'],
    ['#93c47d8c', 'measure-padding'], ['#6fa8dca8', 'measure-content'],
  ]) {
    const pattern = new RegExp(`(margin|border|padding|content|text): "${original}"`, 'gu');
    if ([...result.matchAll(pattern)].length !== 1) {
      throw new Error(`Storybook measure palette changed: expected one ${original} field`);
    }
    result = result.replace(pattern, (_, name) =>
      `get ${name}() { return getComputedStyle(document.documentElement).getPropertyValue('--muxui-semantic-${role}').trim(); }`);
  }
  const translucentLabel = '`${colors$1[type]}dd`';
  if (result.split(translucentLabel).length !== 3) {
    throw new Error('Storybook measure label alpha changed: expected two label fills');
  }
  result = result.replaceAll(translucentLabel, () => 'colors$1[type]');
  const effectDependencies = '[measureActive, context.viewMode]';
  if (result.split(effectDependencies).length !== 2) {
    throw new Error('Storybook measure effect changed: expected one dependency list');
  }
  // Repaint an already active canvas when the Mux colour scheme changes.
  return result.replace(effectDependencies, '[measureActive, context.viewMode, context.globals?.colorScheme]');
}

export function measurePaletteViteConfig(config) {
  if (storybook.version !== '11.0.4') throw new Error(`Review the Mux measure palette for Storybook ${storybook.version}`);
  const paletteChunk = `/storybook/dist/preview/_chunks/${basename(measurePaletteChunk())}`;
  // A prebundled dependency bypasses Vite's normal transform hook in dev, so
  // the preview runtime (which Storybook includes by absolute path) is served
  // from source.
  const withoutRuntime = (include) => include?.filter((id) => !isPreviewRuntime(id));
  return {
    ...config,
    optimizeDeps: { ...config.optimizeDeps, include: withoutRuntime(config.optimizeDeps?.include) },
    plugins: [...(config.plugins ?? []), {
      name: 'muxui-storybook-measure-palette',
      enforce: 'pre',
      config: {
        order: 'post',
        handler(resolved) {
          // Storybook's config hook adds its explicit include after viteFinal.
          // Remove it after that hook; explicit includes win over exclusions.
          if (resolved.optimizeDeps?.include) resolved.optimizeDeps.include = withoutRuntime(resolved.optimizeDeps.include);
        },
      },
      transform(source, id) {
        if (!normalize(id).endsWith(paletteChunk)) return null;
        return { code: projectMeasurePalette(source), map: null };
      },
    }],
  };
}
