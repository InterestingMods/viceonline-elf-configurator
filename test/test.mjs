import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { GAME_PORT, isIPv4, makeSetupCode, normalizeAddress, normalizePublicKey, OFFSETS,
  ORIGINAL_SHA256, ORIGINAL_SIZE, parseSetupCode, patchElf, readProfile } from '../public/core.mjs';

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`PASS ${name}`); }
  catch (error) { console.error(`FAIL ${name}: ${error.stack}`); process.exitCode = 1; }
}
const key = '0123456789abcdef'.repeat(4);
const base = { publicKey: key, port: GAME_PORT, address: '192.168.4.38', mode: 'pinned' };
const sha256 = async (bytes) => createHash('sha256').update(bytes).digest('hex');
const cstring = (bytes, pos, length) => Buffer.from(bytes.subarray(pos, pos + length)).toString('ascii').split('\0')[0];

await test('valid IPv4 and hostnames are normalized', () => {
  assert.equal(normalizeAddress(' 192.168.4.38 '), '192.168.4.38');
  assert.equal(normalizeAddress('VICE.Example.COM.'), 'vice.example.com');
  assert(isIPv4('192.168.100.200'));
});
await test('invalid addresses and URL input are rejected', () => {
  for (const input of ['0.0.0.0', '256.1.2.3', '01.2.3.4', 'https://example.com', 'host:30227', 'a..b', '::1', 'x y']) {
    assert.throws(() => normalizeAddress(input), undefined, input);
  }
});
await test('public key and fixed port are validated', () => {
  assert.equal(normalizePublicKey(key.toUpperCase()), key);
  assert.throws(() => normalizePublicKey('0'.repeat(64)));
  assert.throws(() => readProfile({ publicKey: key, port: 99 }));
  assert.throws(() => readProfile({ publicKey: key, privateKey: 'do-not-import' }));
});
await test('server-public.json with null host imports without an address', () => {
  const profile = readProfile({ format: 'viceonline-experimental-v1', host: null, port: GAME_PORT, publicKey: key });
  assert.equal(profile.address, '');
  assert.equal(profile.publicKey, key);
});
await test('setup codes round-trip public settings and reject invalid data', () => {
  const code = makeSetupCode(base);
  assert(code.startsWith('viceonline:v1:'));
  assert.deepEqual(parseSetupCode(code), { ...base, fallback: '' });
  const encoded = code.slice('viceonline:v1:'.length);
  assert.deepEqual(parseSetupCode(`https://example.com/#vo=${encoded}`), { ...base, fallback: '' });
  assert.throws(() => parseSetupCode('not-a-setup-code'));
});
await test('domain mode validates hostname and fallback sizes', () => {
  assert.throws(() => makeSetupCode({ ...base, address: 'this-hostname-is-too-long.example', mode: 'domain' }));
  assert.throws(() => readProfile({ ...base, fallback: '192.168.100.200' }));
});
await test('wrong-sized ELF is rejected before patching', async () => {
  await assert.rejects(() => patchElf(new Uint8Array(3), base, sha256), /file size/);
});

const fixturePath = process.env.VICE_TEST_ELF;
if (!fixturePath) {
  console.log('SKIP ELF integration tests: set VICE_TEST_ELF to the original v0.6 ELF.');
} else {
  const original = await readFile(fixturePath);
  if (original.length !== ORIGINAL_SIZE || await sha256(original) !== ORIGINAL_SHA256) {
    throw new Error('VICE_TEST_ELF is not the exact original v0.6 ELF.');
  }
  let shortResult;
  await test('short IPv4 patches both address slots and public key', async () => {
    shortResult = await patchElf(original, base, sha256);
    assert.equal(cstring(shortResult.bytes, OFFSETS.hostname, 20), base.address);
    assert.equal(cstring(shortResult.bytes, OFFSETS.fallback, 14), base.address);
    assert.equal(Buffer.from(shortResult.bytes.subarray(OFFSETS.publicKey, OFFSETS.publicKey + 32)).toString('hex'), key);
    assert.deepEqual([...shortResult.bytes.subarray(OFFSETS.fallbackLea, OFFSETS.fallbackLea + 7)], [...original.subarray(OFFSETS.fallbackLea, OFFSETS.fallbackLea + 7)]);
    assert.equal(shortResult.extended, false);
    assert.equal(await sha256(original), ORIGINAL_SHA256);
  });
  await test('long IPv4 redirects fallback to the full primary address', async () => {
    const address = '192.168.100.200';
    const result = await patchElf(original, { ...base, address }, sha256);
    assert.equal(address.length, 15);
    assert.equal(cstring(result.bytes, OFFSETS.hostname, 20), address);
    assert([...result.bytes.subarray(OFFSETS.fallback, OFFSETS.fallback + 14)].every((byte) => byte === 0));
    const view = new DataView(result.bytes.buffer, result.bytes.byteOffset, result.bytes.byteLength);
    assert.equal(0x12120 + view.getInt32(OFFSETS.fallbackDisplacement, true), 0x49fe51);
    assert.equal(result.extended, true);
    assert(result.warnings.some((warning) => /not been tested/.test(warning)));
  });
  await test('runtime hostname uses optional explicit fallback and preserves instruction', async () => {
    const result = await patchElf(original, { ...base, address: 'vice.example.com', mode: 'domain', fallback: '192.168.4.38' }, sha256);
    assert.equal(cstring(result.bytes, OFFSETS.hostname, 20), 'vice.example.com');
    assert.equal(cstring(result.bytes, OFFSETS.fallback, 14), '192.168.4.38');
    assert.deepEqual([...result.bytes.subarray(OFFSETS.fallbackLea, OFFSETS.fallbackLea + 7)], [...original.subarray(OFFSETS.fallbackLea, OFFSETS.fallbackLea + 7)]);
  });
  await test('runtime hostname without a fallback clears the old server address', async () => {
    const result = await patchElf(original, { ...base, address: 'vice.example.com', mode: 'domain' }, sha256);
    assert([...result.bytes.subarray(OFFSETS.fallback, OFFSETS.fallback + 14)].every((byte) => byte === 0));
    assert(result.warnings.some((warning) => /No fallback/.test(warning)));
  });
  await test('modified original ELF is rejected', async () => {
    const modified = Buffer.from(original); modified[20] ^= 1;
    await assert.rejects(() => patchElf(modified, base, sha256), /SHA-256/);
  });
  await test('CLI creates a separate ELF and refuses to overwrite it', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'vice-elf-test-'));
    try {
      const publicFile = path.join(dir, 'server-public.json');
      const output = path.join(dir, 'configured.elf');
      await writeFile(publicFile, JSON.stringify({ publicKey: key, port: GAME_PORT, host: null }));
      const args = ['bin/configure.mjs', '--input', fixturePath, '--output', output, '--profile', publicFile, '--address', base.address];
      const first = spawnSync(process.execPath, args, { encoding: 'utf8' });
      assert.equal(first.status, 0, first.stderr);
      assert.equal(cstring(await readFile(output), OFFSETS.hostname, 20), base.address);
      const expectedHash = await sha256(await readFile(output));
      const second = spawnSync(process.execPath, args, { encoding: 'utf8' });
      assert.notEqual(second.status, 0);
      assert.match(second.stderr, /already exists/);
      assert.equal(await sha256(await readFile(output)), expectedHash);
      assert.equal(await sha256(original), ORIGINAL_SHA256);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
}
if (process.exitCode) process.exit(process.exitCode);
console.log(`${passed} tests passed.`);
