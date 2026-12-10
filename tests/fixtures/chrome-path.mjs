import { existsSync } from 'node:fs';

// The one Chrome finder for the Chromium browser tests: the environment overrides first, then the
// usual macOS and Linux installs. Playwright's managed Firefox and WebKit builds need no path.
const candidates = () => [
  process.env.MUXUI_CHROME_EXECUTABLE,
  process.env.CHROME_BIN,
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/opt/google/chrome/google-chrome',
].filter(Boolean);

/** The first installed Chrome or Chromium, or undefined when there is none. */
export function findChrome() {
  return candidates().find((path) => existsSync(path));
}

/** The first installed Chrome or Chromium; throws when there is none. */
export function requireChrome() {
  const path = findChrome();
  if (!path) throw new Error('Install Chrome or Chromium, or set MUXUI_CHROME_EXECUTABLE, for browser verification.');
  return path;
}
