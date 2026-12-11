// ci-needs: docs-dist
// The docs check: the type check, the unit tests, a build, and the contracts of the built site. With MUXUI_DOCS_DIST set to the absolute path
// of a build, the contracts read that build and the check builds nothing; without it, it builds into a temporary directory of its own and
// removes it. The `// ci-needs: docs-dist` line asks the CI test runner to pass MUXUI_DOCS_DIST, a build of the same commit; `pnpm check`
// leaves it unset.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { withTemporaryBuildDirectory } from './temporary-build.mjs';

const docsRoot = resolve(import.meta.dirname, '..');
const astroCli = resolve(docsRoot, 'node_modules/astro/bin/astro.mjs');

function runNode(label, args) {
	const result = spawnSync(process.execPath, args, {
		cwd: docsRoot,
		env: process.env,
		stdio: 'inherit',
	});
	if (result.error) throw new Error(`${label} failed to start: ${result.error.message}`);
	if (result.status !== 0) throw new Error(`${label} failed with exit code ${result.status ?? 'unknown'}.`);
}

/** Runs every step; `build(outputDirectory)` is called where the build belongs, and the contracts then read `outputDirectory`. */
function check(outputDirectory, build) {
	runNode('Astro type check', [astroCli, 'check']);
	runNode('Temporary docs build lifecycle', ['--test', resolve(docsRoot, 'test/temporary-build.test.mjs')]);
	runNode('Catalog docs contract', [resolve(import.meta.dirname, 'check-docs.mjs')]);
	runNode('Component navigation categories', ['--test', resolve(docsRoot, 'test/component-navigation.test.mjs')]);
	runNode('Component reference projection', ['--test', resolve(docsRoot, 'test/component-reference.test.mjs')]);
	runNode('Typed API reference view', ['--test', resolve(docsRoot, 'test/api-reference.test.mjs')]);
	runNode('Guide links to other families', ['--test', resolve(docsRoot, 'test/guide-links.test.mjs')]);
	runNode('Installation tested profile', ['--test', resolve(docsRoot, 'test/compatibility-profile.test.mjs')]);
	runNode('Blocks loader parity', ['--test', resolve(docsRoot, 'test/blocks-loader.test.mjs')]);
	build(outputDirectory);
	runNode('Rendered source contract', [resolve(import.meta.dirname, 'check-rendered-source.mjs'), outputDirectory]);
	runNode('Component reference contract', [resolve(import.meta.dirname, 'check-component-sections.mjs'), outputDirectory]);
	runNode('Ledger record pins', [resolve(import.meta.dirname, 'check-reference-records.mjs'), outputDirectory]);
	runNode('Shared guidance contract', [resolve(import.meta.dirname, 'check-shared-guidance.mjs'), outputDirectory]);
	runNode('Blocks contract', [resolve(import.meta.dirname, 'check-blocks.mjs'), outputDirectory]);
	runNode('Navigation contract', [resolve(import.meta.dirname, 'check-navigation.mjs'), outputDirectory]);
	runNode('Token path contract', ['--experimental-strip-types', resolve(import.meta.dirname, 'check-token-path.mjs'), outputDirectory]);
}

try {
	const sharedBuild = process.env.MUXUI_DOCS_DIST;
	if (sharedBuild) {
		// A build someone else made and owns: read it, never build into it or remove it. A relative path would mean another folder in each
		// process that reads it.
		if (!isAbsolute(sharedBuild)) throw new Error(`MUXUI_DOCS_DIST must be an absolute path, not "${sharedBuild}".`);
		const outputDirectory = resolve(sharedBuild);
		if (!existsSync(resolve(outputDirectory, 'index.html'))) throw new Error(`MUXUI_DOCS_DIST is ${outputDirectory}, which holds no docs build (no index.html).`);
		check(outputDirectory, () => {});
	} else {
		await withTemporaryBuildDirectory('muxui-docs-check-', (outputDirectory) => check(outputDirectory, () => runNode('Astro build', [astroCli, 'build', '--outDir', outputDirectory])));
	}
} catch (error) {
	console.error(error instanceof Error ? error.message : error);
	process.exitCode = 1;
}
