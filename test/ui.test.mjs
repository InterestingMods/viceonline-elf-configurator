// Integration test of the HTTP server and browser controller using a small simulated DOM.
// It does not replace a test in a real browser.
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { once } from 'node:events';

const fixture = process.env.VICE_TEST_ELF;
if (!fixture) throw new Error('Set VICE_TEST_ELF to the original v0.6 ELF.');
const port = 18791;
const origin = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, ['src/server.mjs'], {
  env: { ...process.env, VICE_CONFIGURATOR_BIND: '127.0.0.1', VICE_CONFIGURATOR_PORT: String(port) },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let stderr = '';
child.stderr.on('data', (data) => { stderr += data.toString(); });
try {
  const [startup] = await once(child.stdout, 'data');
  assert.match(startup.toString(), /running/);
  let response = await fetch(origin);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-security-policy'), /default-src 'self'/);
  assert.match(await response.text(), /Connect your loader/);
  for (const asset of ['/app.mjs', '/core.mjs', '/styles.css']) assert.equal((await fetch(origin + asset)).status, 200);
  response = await fetch(origin + '/api/resolve?name=localhost');
  assert.equal(response.status, 200);
  assert((await response.json()).addresses.includes('127.0.0.1'));
  assert.equal((await fetch(origin, { method: 'POST' })).status, 405);
  const forbidden = await new Promise((resolve, reject) => {
    const req = http.get(origin, { headers: { Host: 'attacker.example' } }, (res) => { res.resume(); resolve(res.statusCode); });
    req.on('error', reject);
  });
  assert.equal(forbidden, 403);
  console.log('PASS HTTP server serves assets, resolves local DNS, and rejects other hostnames and POSTs');

  class Element {
    constructor(id) {
      this.id = id; this.value = ''; this.textContent = ''; this.hidden = false; this.disabled = false;
      this.files = []; this.listeners = {}; this.checked = false; this.open = false;
      this.classList = { toggle() {} };
    }
    addEventListener(name, fn) { (this.listeners[name] ||= []).push(fn); }
    async emit(name, event = {}) { for (const fn of this.listeners[name] || []) await fn(event); }
    appendChild() {} remove() {} focus() {} select() {}
    click() { if (this.id === 'anchor') downloads.push({ url: this.href, name: this.download }); }
  }
  const ids = ['form', 'status', 'elf', 'address', 'public-key', 'fallback', 'file-name', 'profile', 'setup-code',
    'import-code', 'advanced', 'fallback-group', 'generate', 'make-code', 'out-code', 'share-result', 'share-message',
    'copy-result', 'copy-code'];
  const el = Object.fromEntries(ids.map((id) => [id, new Element(id)]));
  const radios = { pinned: new Element('radio-pinned'), domain: new Element('radio-domain') };
  for (const [value, radio] of Object.entries(radios)) {
    radio.value = value;
    let checked = value === 'pinned';
    Object.defineProperty(radio, 'checked', { get: () => checked, set(next) {
      checked = Boolean(next); if (checked) for (const other of Object.values(radios)) if (other !== radio) other.checked = false;
    } });
  }
  const downloads = [];
  const document = {
    getElementById: (id) => el[id],
    querySelectorAll: () => [el.elf, el.address, el['public-key'], el.fallback, ...Object.values(radios)],
    querySelector: (selector) => {
      if (selector === 'input[name="mode"]:checked') return Object.values(radios).find((r) => r.checked);
      const match = selector.match(/\[value="(pinned|domain)"\]/);
      if (match) return radios[match[1]];
      throw new Error(`Unexpected selector: ${selector}`);
    },
    createElement: (tag) => { assert.equal(tag, 'a'); return new Element('anchor'); },
    body: new Element('body'),
  };
  globalThis.document = document;
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
  Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async () => {} } }, configurable: true });
  globalThis.location = { hash: '', href: origin + '/' };
  const nodeFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = (url, options) => { requests.push(String(url)); return nodeFetch(new URL(url, origin), options); };
  const nativeTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms) => { const timer = nativeTimeout(fn, ms); timer.unref(); return timer; };
  await import('../public/app.mjs');

  await el.form.emit('submit', { preventDefault() {} });
  assert.match(el.status.textContent, /Choose the original/);
  const original = await readFile(fixture);
  el.elf.files = [{ name: 'LeonidaLoader_v0.6.elf', arrayBuffer: async () => original.buffer.slice(original.byteOffset, original.byteOffset + original.byteLength) }];
  await el.elf.emit('change');
  const key = '0123456789abcdef'.repeat(4);
  el.profile.files = [{ size: 200, text: async () => JSON.stringify({ publicKey: key, host: null, port: 30227 }) }];
  await el.profile.emit('change');
  assert.equal(el['public-key'].value, key);
  el.address.value = '192.168.4.38';
  await el.address.emit('input');
  await el.form.emit('submit', { preventDefault() {} });
  assert.equal(downloads.length, 1, el.status.textContent);
  let output = Buffer.from(await (await nodeFetch(downloads[0].url)).arrayBuffer());
  assert.equal(output.subarray(0x4a3e51, 0x4a3e51 + 20).toString('ascii').split('\0')[0], '192.168.4.38');
  assert.equal(output.subarray(0x4a6385, 0x4a6385 + 14).toString('ascii').split('\0')[0], '192.168.4.38');
  assert.equal(output.subarray(0x4e7e40, 0x4e7e60).toString('hex'), key);
  assert.match(el.status.textContent, /original file was not changed/i);
  console.log('PASS simulated browser imports public JSON and generates the expected ELF');

  el.address.value = '192.168.100.200';
  await el.address.emit('input');
  await el.form.emit('submit', { preventDefault() {} });
  assert.equal(downloads.length, 2, el.status.textContent);
  output = Buffer.from(await (await nodeFetch(downloads[1].url)).arrayBuffer());
  assert.equal(output.readInt32LE(0x1611c) + 0x12120, 0x49fe51);
  assert.match(el.status.textContent, /not been tested on PS5/);
  console.log('PASS simulated browser handles long IPv4 and reports PS5 limitation');

  radios.domain.checked = true;
  el.address.value = 'vice.example.com';
  await el.form.emit('submit', { preventDefault() {} });
  assert.equal(downloads.length, 3, el.status.textContent);
  output = Buffer.from(await (await nodeFetch(downloads[2].url)).arrayBuffer());
  assert.equal(output.subarray(0x4a3e51, 0x4a3e51 + 20).toString('ascii').split('\0')[0], 'vice.example.com');
  assert(output.subarray(0x4a6385, 0x4a6385 + 14).every((byte) => byte === 0));
  assert.match(el.status.textContent, /No fallback IPv4/);
  console.log('PASS simulated browser domain mode clears the old fallback');

  radios.pinned.checked = true;
  el.address.value = '192.168.4.38';
  await el['make-code'].emit('click');
  assert.match(el['out-code'].value, /^viceonline:v1:/);
  const code = el['out-code'].value;
  el.address.value = ''; el['public-key'].value = ''; el['setup-code'].value = code;
  await el['import-code'].emit('click');
  assert.equal(el.address.value, '192.168.4.38');
  assert.equal(el['public-key'].value, key);
  assert.deepEqual(requests, []); // No browser-side upload or resolution in these IP-only cases.
  assert.equal(createHash('sha256').update(await readFile(fixture)).digest('hex'), 'c4024da2a8e6e1958fb61c83de31e1427ddce7d9740f81f20db515cd6a8dccf0');
  console.log('PASS simulated setup-code import; original ELF unchanged and no ELF upload');

  el.address.value = 'localhost';
  await el.address.emit('input');
  await el.form.emit('submit', { preventDefault() {} });
  assert.equal(downloads.length, 4, el.status.textContent);
  output = Buffer.from(await (await nodeFetch(downloads[3].url)).arrayBuffer());
  assert.equal(output.subarray(0x4a3e51, 0x4a3e51 + 20).toString('ascii').split('\0')[0], '127.0.0.1');
  assert.match(el.status.textContent, /DNS changes will not update/);
  assert.match(el.status.textContent, /points to the PS5 itself/);
  assert.deepEqual(requests, ['/api/resolve?name=localhost']);
  console.log('PASS simulated browser resolves a hostname, pins its IPv4, and warns about loopback');
} finally {
  child.kill('SIGTERM');
  if (stderr) console.error(stderr);
}
