/*
 * Receives the Figma export scripts' POSTs and saves each body under an
 * output folder outside the repository: POST /save/<path> writes
 * <output>/<path>. Listens on the loopback addresses only; the Desktop Bridge plugin may
 * fetch only localhost ports 9223 to 9232.
 *   node export/receive.mjs <output folder> [port, default 9231]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, relative, resolve, sep } from 'node:path';
import { outsideRepository } from './outside.mjs';

const [folder, port = '9231'] = process.argv.slice(2);
if (!folder) {
  console.error('usage: node export/receive.mjs <output folder outside the repository> [port]');
  process.exit(2);
}
const output = outsideRepository(folder);
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };

const handle = (request, response) => {
  const name = decodeURIComponent(new URL(request.url, 'http://localhost').pathname).replace(/^\/save\//u, '');
  const target = resolve(output, name);
  const inside = relative(output, target);
  if (request.method === 'OPTIONS') return response.writeHead(204, cors).end();
  if (request.method !== 'POST' || !request.url.startsWith('/save/') || !inside || inside.startsWith(`..${sep}`) || inside === '..') return response.writeHead(404, cors).end();
  const chunks = [];
  request.on('data', (chunk) => chunks.push(chunk));
  request.on('end', () => {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, Buffer.concat(chunks));
    console.log(`saved ${inside}`);
    response.writeHead(200, cors).end('ok');
  });
};
// `localhost` may resolve to either loopback address.
for (const host of ['127.0.0.1', '::1']) createServer(handle).listen(Number(port), host, () => console.log(`saving to ${output} on http://${host.includes(':') ? `[${host}]` : host}:${port}/`));
