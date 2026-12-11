/* Export files hold node ids, keys and sample text, so they live outside the repository. */
import { existsSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const repository = realpathSync(fileURLToPath(new URL('../../../../', import.meta.url)));

/** The absolute path of `path`; throws when it is inside this checkout (links resolved). */
export function outsideRepository(path) {
  const absolute = resolve(path);
  let existing = absolute;
  while (!existsSync(existing) && dirname(existing) !== existing) existing = dirname(existing);
  const inside = relative(repository, resolve(realpathSync(existing), relative(existing, absolute)));
  if (inside !== '..' && !inside.startsWith(`..${sep}`) && !isAbsolute(inside)) throw new Error(`${path} is inside the repository; export files hold ids, keys and sample text, so keep them outside it`);
  return absolute;
}
