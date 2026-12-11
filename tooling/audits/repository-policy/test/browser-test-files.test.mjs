import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const repositoryRoot = resolve(import.meta.dirname, '../../../..');
const workflow = readFileSync(resolve(repositoryRoot, '.github/workflows/ci.yml'), 'utf8');
const { devDependencies } = JSON.parse(readFileSync(resolve(repositoryRoot, 'packages/react/package.json'), 'utf8'));

// The image's browser builds only launch from the playwright-core version that built them.
test('the CI Playwright image for WebKit is tagged with the playwright-core version React pins', () => {
  const images = workflow.match(/mcr\.microsoft\.com\/playwright[\w.:-]*/gu) ?? [];
  assert.ok(images.length > 0, 'ci.yml names a Playwright image');
  for (const image of images) assert.equal(image, `mcr.microsoft.com/playwright:v${devDependencies['playwright-core']}-noble`);
  // The generate job gives the WebKit entries that image as their container (release-lineage.test.mjs runs it).
  assert.match(workflow, /^ {10}WEBKIT_CONTAINER: '\{"image":"mcr\.microsoft\.com\/playwright:/mu);
  assert.match(workflow, /^ {4}container: \$\{\{ matrix\.container \|\| '' \}\}$/mu);
});

// A cached build from another driver version would not launch, so the key changes with the pin.
test('each CI Firefox job caches its build under the playwright-core version React pins, and installs it on a miss', () => {
  const key = /^ {6}- name: Firefox cache key\n {8}id: firefox\n {8}if: matrix\.engine == 'firefox'\n {8}run: \|\n((?: {10}.*\n)+)/mu.exec(workflow)?.[1];
  assert.ok(key, 'the browser job has a Firefox cache key step');
  // Install and tests use the cached folder.
  assert.match(key, /^ {10}echo "PLAYWRIGHT_BROWSERS_PATH=\$HOME\/\.cache\/ms-playwright-firefox" >> "\$GITHUB_ENV"$/mu);
  assert.match(key, /^ {10}echo "key=playwright-firefox-\$RUNNER_OS-\$ImageOS-\$\(node -p "require\('\.\/packages\/react\/package\.json'\)\.devDependencies\['playwright-core'\]"\)" >> "\$GITHUB_OUTPUT"$/mu);
  // The job restores and saves that key itself, so a miss (an eviction, a new pin) installs instead of failing,
  // and no job waits on another job's cache.
  assert.match(workflow, /^ {8}id: firefox-cache\n {8}if: matrix\.engine == 'firefox'\n {8}uses: actions\/cache@v\d+\n {8}with:\n {10}path: ~\/\.cache\/ms-playwright-firefox\n {10}key: \$\{\{ steps\.firefox\.outputs\.key \}\}\n/mu);
  assert.match(workflow, /^ {8}if: matrix\.engine == 'firefox' && steps\.firefox-cache\.outputs\.cache-hit != 'true'\n {8}run: pnpm --filter @muxui\/react exec playwright-core install firefox$/mu);
  assert.doesNotMatch(workflow, /fail-on-cache-miss|needs\.browsers/u);
});
