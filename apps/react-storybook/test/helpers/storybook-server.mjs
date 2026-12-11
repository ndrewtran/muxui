import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const appRoot = resolve(import.meta.dirname, '../..');
const host = '127.0.0.1';
// How long a Storybook the test starts itself may take to serve its index before the test fails with its output. It serves
// it in about 2 s here, since Vite compiles stories as pages ask for them.
const serverTimeoutMs = 30_000;

function configuredPort() {
  const value = process.env.MUXUI_STORYBOOK_A11Y_PORT;
  if (value === undefined || value === '') return undefined;
  const port = Number(value);
  assert.ok(Number.isInteger(port) && port >= 0 && port <= 65_535, `MUXUI_STORYBOOK_A11Y_PORT must be a valid TCP port (or 0 for an ephemeral port), got ${value}`);
  return port;
}

async function reservePort(preferredPort) {
  const server = createServer();
  try {
    await new Promise((resolvePromise, reject) => {
      server.once('error', reject);
      server.listen({ host, port: preferredPort ?? 0 }, resolvePromise);
    });
    const address = server.address();
    assert.ok(address && typeof address === 'object', 'Storybook test could not determine its reserved port');
    return address.port;
  } finally {
    if (server.listening) {
      await new Promise((resolvePromise, reject) => {
        server.close((error) => (error ? reject(error) : resolvePromise()));
      });
    }
  }
}

function outputBuffer() {
  const chunks = [];
  return {
    append(chunk) {
      chunks.push(String(chunk));
      if (chunks.length > 80) chunks.shift();
    },
    read() {
      return chunks.join('').trim();
    },
  };
}

function terminateProcess(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolvePromise) => {
    let settled = false;
    const settle = () => {
      if (settled) return;
      settled = true;
      resolvePromise();
    };
    child.once('exit', settle);
    child.once('close', settle);
    child.kill('SIGTERM');
    setTimeout(() => {
      if (!settled) {
        child.kill('SIGKILL');
        child.once('exit', settle);
        setTimeout(settle, 1_000).unref();
      }
    }, 5_000).unref();
  });
}

export function throwIfAborted(signal) {
  if (signal.aborted) throw signal.reason ?? new Error('Storybook audit was aborted');
}

export function createAuditResources(signal) {
  let storybook;
  let browser;
  let closed = false;
  let closePromise;

  const closeResources = () => {
    if (closePromise) return closePromise;
    closed = true;
    closePromise = (async () => {
      try {
        await browser?.close();
      } finally {
        await terminateProcess(storybook);
      }
    })();
    return closePromise;
  };
  const closeOnAbort = () => {
    void closeResources().catch(() => {});
  };
  signal.addEventListener('abort', closeOnAbort, { once: true });

  return {
    async trackStorybook(child) {
      storybook = child;
      if (closed) await terminateProcess(child);
    },
    async trackBrowser(instance) {
      browser = instance;
      if (closed) await instance.close();
    },
    close() {
      signal.removeEventListener('abort', closeOnAbort);
      return closeResources();
    },
  };
}

async function startStorybook(port, signal) {
  throwIfAborted(signal);
  const stdout = outputBuffer();
  const stderr = outputBuffer();
  const child = spawn(resolve(appRoot, 'node_modules/.bin/storybook'), [
    'dev',
    '--ci',
    '--host',
    host,
    '--port',
    String(port),
  ], {
    cwd: appRoot,
    env: { ...process.env, BROWSER: 'none' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let spawnError;
  child.once('error', (error) => {
    spawnError = error;
  });
  child.stdout.on('data', (chunk) => stdout.append(chunk));
  child.stderr.on('data', (chunk) => stderr.append(chunk));

  const baseUrl = `http://${host}:${port}`;
  const deadline = Date.now() + serverTimeoutMs;
  let exit;
  const exited = new Promise((resolvePromise) => {
    child.once('exit', (code, signal) => {
      exit = { code, signal };
      resolvePromise();
    });
  });

  try {
    while (Date.now() < deadline) {
      throwIfAborted(signal);
      if (spawnError) {
        throw new Error(`Could not start Storybook: ${spawnError.message}\n${stderr.read()}\n${stdout.read()}`);
      }
      if (exit) {
        throw new Error(`Storybook exited before readiness (code ${exit.code ?? 'null'}, signal ${exit.signal ?? 'null'})\n${stderr.read()}\n${stdout.read()}`);
      }
      try {
        const response = await fetch(`${baseUrl}/index.json`, {
          signal: AbortSignal.any([AbortSignal.timeout(1_000), signal]),
        });
        if (response.ok) {
          const index = await response.json();
          if (index?.entries && typeof index.entries === 'object') {
            throwIfAborted(signal);
            return { child, baseUrl, stdout, stderr };
          }
        }
      } catch (error) {
        if (signal.aborted) throw error;
        // Storybook may still be compiling or restarting its Vite server.
      }
      await Promise.race([
        delay(100, undefined, { signal }),
        exited,
      ]);
    }
    throw new Error(`Storybook did not become ready within ${serverTimeoutMs}ms\n${stderr.read()}\n${stdout.read()}`);
  } catch (error) {
    await terminateProcess(child);
    throw error;
  }
}

/** Fails by name when `MUXUI_STORYBOOK_URL` does not serve a Storybook index, rather than with a bare fetch error later. */
async function probeStorybook(baseUrl, signal) {
  let problem;
  try {
    const response = await fetch(`${baseUrl}/index.json`, { signal: AbortSignal.any([AbortSignal.timeout(10_000), signal]) });
    const index = response.ok ? await response.json().catch(() => null) : null;
    if (!response.ok) problem = `HTTP ${response.status}`;
    else if (!index?.entries || typeof index.entries !== 'object') problem = 'no Storybook index';
  } catch (error) {
    if (signal.aborted) throw error;
    problem = error.cause?.code ?? error.message;
  }
  throwIfAborted(signal);
  if (problem) throw new Error(`MUXUI_STORYBOOK_URL_UNREACHABLE: ${baseUrl}/index.json (from MUXUI_STORYBOOK_URL) gave ${problem}`);
}

/**
 * The Storybook a test audits. With `MUXUI_STORYBOOK_URL` set it is that running Storybook, which the test never stops;
 * otherwise the test starts its own on a free port (or `MUXUI_STORYBOOK_A11Y_PORT`), tracked by `resources` so it stops with them.
 */
export async function openStorybook(signal, resources) {
  throwIfAborted(signal);
  const external = process.env.MUXUI_STORYBOOK_URL;
  if (external) {
    let url;
    try {
      url = new URL(external);
    } catch {
      throw new Error(`MUXUI_STORYBOOK_URL_INVALID: expected the address of a running Storybook, got ${external}`);
    }
    const baseUrl = url.href.replace(/\/+$/u, '');
    await probeStorybook(baseUrl, signal);
    return { baseUrl };
  }
  const preferredPort = configuredPort();
  let port;
  try {
    port = await reservePort(preferredPort);
  } catch (error) {
    if (preferredPort === undefined) throw error;
    port = await reservePort(undefined);
  }
  throwIfAborted(signal);
  const started = await startStorybook(port, signal);
  await resources.trackStorybook(started.child);
  throwIfAborted(signal);
  return { baseUrl: started.baseUrl };
}
