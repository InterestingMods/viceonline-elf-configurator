import http from 'node:http';
import { promises as dns } from 'node:dns';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { normalizeAddress, isIPv4 } from '../public/core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const bind = process.env.VICE_CONFIGURATOR_BIND || '127.0.0.1';
const port = Number(process.env.VICE_CONFIGURATOR_PORT || 8790);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('VICE_CONFIGURATOR_PORT must be 1–65535.');
const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.mjs', ['app.mjs', 'text/javascript; charset=utf-8']],
  ['/core.mjs', ['core.mjs', 'text/javascript; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
]);

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }); res.end('Method not allowed'); return;
  }
  // Protect the local DNS endpoint against DNS-rebinding requests from arbitrary hostnames.
  const hostHeader = req.headers.host || '';
  if (!/^(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/i.test(hostHeader)) {
    res.writeHead(403); res.end('Use 127.0.0.1 or localhost to access this app.'); return;
  }
  let url;
  try { url = new URL(req.url, 'http://localhost'); }
  catch { res.writeHead(400); res.end('Bad request'); return; }
  if (url.pathname === '/api/resolve') {
    try {
      const name = normalizeAddress(url.searchParams.get('name'));
      if (isIPv4(name)) throw new Error('Enter a hostname.');
      const results = await dns.lookup(name, { family: 4, all: true, verbatim: true });
      const addresses = [...new Set(results.map((item) => item.address).filter(isIPv4))];
      if (!addresses.length) throw new Error('No IPv4 address was found.');
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ addresses }));
    } catch (error) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: `Could not resolve this hostname to IPv4. Check DNS or enter the IPv4 address directly.` }));
    }
    return;
  }
  const file = files.get(url.pathname);
  if (!file) { res.writeHead(404); res.end('Not found'); return; }
  try {
    const data = await readFile(path.join(root, file[0]));
    res.writeHead(200, { 'Content-Type': file[1], 'Content-Length': data.length });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    res.writeHead(500); res.end('Could not load application files.');
  }
});
server.on('error', (error) => {
  console.error(`Configurator could not start: ${error.message}`);
  console.error('If the port is in use, set VICE_CONFIGURATOR_PORT to another local port.');
  process.exitCode = 1;
});
server.listen(port, bind, () => {
  console.log(`ViceOnline ELF Configurator is running.`);
  console.log(`Open http://127.0.0.1:${port} in a browser on this computer.`);
  if (bind !== '127.0.0.1') console.log(`Listening on ${bind}; restrict published access to localhost.`);
  console.log('Keep this terminal open. Press Ctrl+C to stop.');
});
