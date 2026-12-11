import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, sep } from 'node:path';

export function normalizePath(path) {
  return path.split(sep).join('/').replace(/^\.\//, '');
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

export async function loadPolicy(repositoryRoot) {
  const path = join(
    repositoryRoot,
    'tooling/audits/repository-policy/repository-policy.json',
  );
  return JSON.parse(await readFile(path, 'utf8'));
}

export function generatedText({ source, body, policy }) {
  const digest = sha256(body);
  return [
    `// ${policy.generatedMarkers.source} ${source}`,
    `// ${policy.generatedMarkers.digest} sha256:${digest}`,
    body,
  ].join('\n');
}
