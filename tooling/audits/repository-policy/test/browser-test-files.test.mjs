import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

// The image's browser builds only launch from the playwright-core version that built them.
test('the CI Playwright image is tagged with the playwright-core version React pins', () => {
  const repositoryRoot = resolve(import.meta.dirname, '../../../..');
  const workflow = readFileSync(resolve(repositoryRoot, '.github/workflows/ci.yml'), 'utf8');
  const { devDependencies } = JSON.parse(readFileSync(resolve(repositoryRoot, 'packages/react/package.json'), 'utf8'));
  const images = workflow.match(/mcr\.microsoft\.com\/playwright\S*/gu) ?? [];
  assert.ok(images.length > 0, 'ci.yml names a Playwright image');
  for (const image of images) assert.equal(image, `mcr.microsoft.com/playwright:v${devDependencies['playwright-core']}-noble`);
});
