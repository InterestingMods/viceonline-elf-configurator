// The supported offsets and instruction bytes apply only to the exact SHA-256 below.
export const ORIGINAL_SHA256 = 'c4024da2a8e6e1958fb61c83de31e1427ddce7d9740f81f20db515cd6a8dccf0';
export const ORIGINAL_SIZE = 15808504;
export const GAME_PORT = 30227;
export const OFFSETS = Object.freeze({
  publicKey: 0x4e7e40,
  hostname: 0x4a3e51,
  fallback: 0x4a6385,
  fallbackLea: 0x16119,
  fallbackDisplacement: 0x1611c,
});
const HOST_SLOT = 20;
const FALLBACK_SLOT = 14;
const ORIGINAL_HOST = 'wanda227.mikrus.xyz';
const ORIGINAL_FALLBACK = '157.180.59.31';
const ORIGINAL_LEA = [0x48, 0x8d, 0x35, 0x65, 0x02, 0x49, 0x00];
// RIP after the LEA is 0x12120; the existing primary string is at VA 0x49fe51.
// The new signed RIP-relative displacement is 0x49fe51 - 0x12120 = 0x48dd31.
const EXTENDED_DISPLACEMENT = [0x31, 0xdd, 0x48, 0x00];
const encoder = new TextEncoder();

export function isIPv4(value) {
  const parts = value.split('.');
  return parts.length === 4 && parts.every((part) =>
    /^(0|[1-9][0-9]{0,2})$/.test(part) && Number(part) <= 255);
}

export function normalizeAddress(value) {
  if (typeof value !== 'string') throw new Error('Enter a server IPv4 address or hostname.');
  let address = value.trim();
  if (!address || address.length > 253 || /[^\x21-\x7e]/.test(address)) {
    throw new Error('Enter an ASCII IPv4 address or hostname, without spaces.');
  }
  if (address.includes(':') || address.includes('/') || address.includes('?') || address.includes('#')) {
    throw new Error('Enter only the hostname or IPv4 address, without https://, a port, or a path. IPv6 is not supported.');
  }
  if (isIPv4(address)) {
    if (address === '0.0.0.0' || address === '255.255.255.255') {
      throw new Error('Enter a usable server address, not a wildcard or broadcast address.');
    }
    return address;
  }
  if (/^[0-9.]+$/.test(address)) throw new Error('That IPv4 address is invalid.');
  address = address.toLowerCase().replace(/\.$/, '');
  const labels = address.split('.');
  if (!labels.every((label) => label.length >= 1 && label.length <= 63 &&
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label))) {
    throw new Error('That hostname is invalid. Use ASCII letters, numbers, dots, and hyphens.');
  }
  return address;
}

export function normalizePublicKey(value) {
  if (typeof value !== 'string') throw new Error('A 32-byte server public key is required.');
  const key = value.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(key) || /^0+$/.test(key)) {
    throw new Error('The server public key must be 64 hexadecimal characters and not all zero.');
  }
  return key;
}

export function readProfile(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid server profile.');
  if (Object.keys(value).some((key) => /private/i.test(key))) {
    throw new Error('This file appears to contain private key material. Import server-public.json instead.');
  }
  const port = value.port == null ? GAME_PORT : Number(value.port);
  if (port !== GAME_PORT) throw new Error(`This loader uses UDP port ${GAME_PORT}; other ports are not supported.`);
  const publicKey = normalizePublicKey(value.publicKey);
  const rawHost = value.address ?? value.host ?? '';
  const address = rawHost === '' || rawHost === null ? '' : normalizeAddress(rawHost);
  const mode = value.mode == null ? 'pinned' : value.mode;
  if (mode !== 'pinned' && mode !== 'domain') throw new Error('Unknown address mode in server profile.');
  let fallback = '';
  if (value.fallback != null && value.fallback !== '') {
    fallback = normalizeAddress(value.fallback);
    if (!isIPv4(fallback) || fallback.length > FALLBACK_SLOT - 1) {
      throw new Error('The domain fallback must be an IPv4 address no longer than 13 characters.');
    }
  }
  return { address, publicKey, port: GAME_PORT, mode, fallback };
}

function toBase64Url(text) {
  const bytes = encoder.encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value) {
  if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length > 4096) throw new Error('Invalid setup code.');
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4));
  return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

export function makeSetupCode(profile) {
  const p = readProfile(profile);
  if (!p.address) throw new Error('Enter the server address before creating a setup code.');
  if (p.mode === 'domain' && (isIPv4(p.address) || encoder.encode(p.address).length > HOST_SLOT - 1)) {
    throw new Error('Runtime domain mode requires a hostname of at most 19 ASCII characters.');
  }
  const publicProfile = { format: 'viceonline-setup-v1', address: p.address, publicKey: p.publicKey,
    port: GAME_PORT, mode: p.mode, ...(p.mode === 'domain' && p.fallback ? { fallback: p.fallback } : {}) };
  return 'viceonline:v1:' + toBase64Url(JSON.stringify(publicProfile));
}

export function parseSetupCode(input) {
  if (typeof input !== 'string' || input.trim().length > 8192) throw new Error('Invalid setup code.');
  const text = input.trim();
  let encoded;
  if (text.startsWith('viceonline:v1:')) {
    encoded = text.slice('viceonline:v1:'.length);
  } else {
    try {
      const url = new URL(text);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error();
      encoded = new URLSearchParams(url.hash.slice(1)).get('vo');
      if (!encoded) throw new Error();
    } catch {
      throw new Error('Paste a viceonline:v1: setup code or a setup URL containing #vo=.');
    }
  }
  try { return readProfile(JSON.parse(fromBase64Url(encoded))); }
  catch (error) {
    if (error instanceof SyntaxError || error.name === 'InvalidCharacterError' || error instanceof TypeError) {
      throw new Error('Invalid setup code.');
    }
    throw error;
  }
}

function writeString(output, offset, size, text) {
  const bytes = encoder.encode(text);
  if (bytes.length >= size) throw new Error('The address does not fit in the loader.');
  output.fill(0, offset, offset + size);
  output.set(bytes, offset);
}

function readCString(bytes, offset, size) {
  const region = bytes.subarray(offset, offset + size);
  const end = region.indexOf(0);
  if (end < 0) throw new Error('Original ELF string validation failed.');
  return new TextDecoder().decode(region.subarray(0, end));
}

export async function patchElf(original, config, sha256) {
  if (!(original instanceof Uint8Array) || original.length !== ORIGINAL_SIZE) {
    throw new Error('Unsupported ELF: the file size does not match the known original v0.6 build.');
  }
  if (typeof sha256 !== 'function') throw new Error('SHA-256 is unavailable.');
  const originalHash = await sha256(original);
  if (originalHash.toLowerCase() !== ORIGINAL_SHA256) {
    throw new Error('Unsupported or modified ELF: its SHA-256 does not match the known original v0.6 build.');
  }
  if (readCString(original, OFFSETS.hostname, HOST_SLOT) !== ORIGINAL_HOST ||
      readCString(original, OFFSETS.fallback, FALLBACK_SLOT) !== ORIGINAL_FALLBACK ||
      !ORIGINAL_LEA.every((byte, i) => original[OFFSETS.fallbackLea + i] === byte)) {
    throw new Error('Original ELF layout validation failed. No output was created.');
  }

  const profile = readProfile(config);
  if (!profile.address) throw new Error('Enter the server address.');
  const output = new Uint8Array(original);
  let extended = false;
  let fallback = '';
  const warnings = [];

  if (profile.mode === 'domain') {
    if (isIPv4(profile.address)) throw new Error('Runtime domain mode requires a hostname, not an IPv4 address.');
    if (encoder.encode(profile.address).length > HOST_SLOT - 1) {
      throw new Error('Runtime domain mode supports hostnames of at most 19 ASCII characters. Use pinned IPv4 mode for longer names.');
    }
    fallback = profile.fallback;
    warnings.push('Runtime DNS mode has not been tested on PS5 hardware.');
    if (!fallback) warnings.push('No fallback IPv4 is configured; if DNS fails, the connection will fail.');
  } else {
    if (!isIPv4(profile.address)) throw new Error('Resolve the hostname to IPv4 before creating a pinned-address ELF.');
    if (profile.address.startsWith('127.')) {
      warnings.push('A 127.x.x.x address points to the PS5 itself, not your Linux computer. Use the server’s LAN or public address.');
    }
    if (profile.address.length <= FALLBACK_SLOT - 1) {
      fallback = profile.address;
    } else {
      extended = true;
      warnings.push('The extended IPv4 patch changes one instruction and has not been tested on PS5 hardware.');
    }
  }

  writeString(output, OFFSETS.hostname, HOST_SLOT, profile.address);
  // Erase the old address even when no fallback is supplied; never leave the original server as a fallback.
  writeString(output, OFFSETS.fallback, FALLBACK_SLOT, fallback);
  if (extended) output.set(EXTENDED_DISPLACEMENT, OFFSETS.fallbackDisplacement);
  for (let i = 0; i < 32; i++) output[OFFSETS.publicKey + i] = parseInt(profile.publicKey.slice(i * 2, i * 2 + 2), 16);

  const permitted = [
    [OFFSETS.hostname, OFFSETS.hostname + HOST_SLOT],
    [OFFSETS.fallback, OFFSETS.fallback + FALLBACK_SLOT],
    [OFFSETS.publicKey, OFFSETS.publicKey + 32],
    ...(extended ? [[OFFSETS.fallbackDisplacement, OFFSETS.fallbackDisplacement + 4]] : []),
  ];
  for (let i = 0; i < output.length; i++) {
    if (output[i] !== original[i] && !permitted.some(([start, end]) => i >= start && i < end)) {
      throw new Error('Unexpected change outside the permitted ELF ranges. No output was created.');
    }
  }
  return { bytes: output, address: profile.address, fallback, extended, warnings };
}
