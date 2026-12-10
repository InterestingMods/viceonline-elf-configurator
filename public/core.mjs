export const GAME_PORT = 30227;

export const ELF_PROFILES = Object.freeze({
  v06: Object.freeze({
    sha256: 'c4024da2a8e6e1958fb61c83de31e1427ddce7d9740f81f20db515cd6a8dccf0',
    size: 15808504,
    offsets: Object.freeze({
      publicKey: 0x4e7e40,
      hostname: 0x4a3e51,
      fallback: 0x4a6385,
      fallbackLea: 0x16119,
      fallbackDisplacement: 0x1611c,
    }),
    host: 'wanda227.mikrus.xyz',
    fallback: '157.180.59.31',
    lea: [0x48, 0x8d, 0x35, 0x65, 0x02, 0x49, 0x00],
  }),
  r48: Object.freeze({
    sha256: '7ed2ffac44e4620cd51a903d36a184e52c32e8abe39bb8b970dcad492bb1a097',
    size: 15841504,
    offsets: Object.freeze({
      publicKey: 0x4e8060,
      hostname: 0x4a40ca,
      fallback: 0x4a6641,
      fallbackLea: null,
      fallbackDisplacement: null,
    }),
    host: 'wanda227.mikrus.xyz',
    fallback: '157.180.59.31',
    lea: null,
  }),
  r48_15p: Object.freeze({
    sha256: '3789e47b31a9f9349306c115192592619b84d43a6449f858df667fd700d74290',
    size: 15841504,
    offsets: Object.freeze({
      publicKey: 0x4e8060,
      hostname: 0x4a40ca,
      fallback: 0x4a6641,
      fallbackLea: null,
      fallbackDisplacement: null,
    }),
    host: 'wanda227.mikrus.xyz',
    fallback: '157.180.59.31',
    lea: null,
  }),
  r48_15p_v4: Object.freeze({
    sha256: 'd338cc97be538e7ca104e9a7a6793362c00e07bf41d4c596325fb5925da6239f',
    size: 15841504,
    offsets: Object.freeze({
      publicKey: 0x4e8060,
      hostname: 0x4a40ca,
      fallback: 0x4a6641,
      fallbackLea: null,
      fallbackDisplacement: null,
    }),
    host: 'wanda227.mikrus.xyz',
    fallback: '157.180.59.31',
    lea: null,
  }),
  r48_15p_v5_full: Object.freeze({
    sha256: '3789e47b31a9f9349306c115192592619b84d43a6449f858df667fd700d74290',
    size: 15841504,
    offsets: Object.freeze({
      publicKey: 0x4e8060,
      hostname: 0x4a40ca,
      fallback: 0x4a6641,
      fallbackLea: null,
      fallbackDisplacement: null,
    }),
    host: 'wanda227.mikrus.xyz',
    fallback: '157.180.59.31',
    lea: null,
  }),
});

export const ORIGINAL_SHA256 = ELF_PROFILES.v06.sha256;
export const ORIGINAL_SIZE = ELF_PROFILES.v06.size;
export const OFFSETS = ELF_PROFILES.v06.offsets;

const HOST_SLOT = 20;
const FALLBACK_SLOT = 14;
const ORIGINAL_HOST = 'wanda227.mikrus.xyz';
const ORIGINAL_FALLBACK = '157.180.59.31';
const ORIGINAL_LEA = [0x48, 0x8d, 0x35, 0x65, 0x02, 0x49, 0x00];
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

export function detectElfProfile(bytes) {
  if (!(bytes instanceof Uint8Array)) return null;
  const matches = [];
  for (const [name, p] of Object.entries(ELF_PROFILES)) {
    if (bytes.length === p.size) matches.push({ name, ...p });
  }
  if (matches.length === 0) return null;
  if (matches.length === 1) return matches[0];
  return null;
}

export async function patchElf(original, config, sha256) {
  const candidates = Object.values(ELF_PROFILES).filter(p => original.length === p.size);
  if (candidates.length === 0) {
    throw new Error('Unsupported ELF: file size does not match any known build (v0.6, r48, or r48 15p).');
  }
  let profile;
  if (typeof sha256 === 'function') {
    const originalHash = await sha256(original);
    profile = candidates.find(p => p.sha256 === originalHash.toLowerCase());
    if (!profile) {
      const names = candidates.map(c => c.name).join(', ');
      throw new Error('Unsupported or modified ELF: SHA-256 does not match any known build. Candidates by size: ' + names + '.');
    }
  } else {
    if (candidates.length > 1) {
      throw new Error('Multiple ELF builds match this file size. SHA-256 verification is required.');
    }
    profile = candidates[0];
  }
  const profileName = Object.keys(ELF_PROFILES).find(k => ELF_PROFILES[k] === profile);
  profile = { name: profileName, ...profile };
  const offs = profile.offsets;
  if (profile.name === 'v06') {
    if (readCString(original, offs.hostname, HOST_SLOT) !== profile.host ||
        readCString(original, offs.fallback, FALLBACK_SLOT) !== profile.fallback) {
      throw new Error('Original ELF layout validation failed. No output was created.');
    }
  } else {
    try {
      readCString(original, offs.hostname, HOST_SLOT);
      readCString(original, offs.fallback, FALLBACK_SLOT);
    } catch {
      throw new Error('Original ELF layout validation failed. No output was created.');
    }
  }
  if (profile.lea && !profile.lea.every((byte, i) => original[offs.fallbackLea + i] === byte)) {
    throw new Error('Original ELF instruction validation failed. No output was created.');
  }

  const cfg = readProfile(config);
  if (!cfg.address) throw new Error('Enter the server address.');
  const output = new Uint8Array(original);
  let extended = false;
  let fallback = '';
  const warnings = [];

  if (cfg.mode === 'domain') {
    if (isIPv4(cfg.address)) throw new Error('Runtime domain mode requires a hostname, not an IPv4 address.');
    if (encoder.encode(cfg.address).length > HOST_SLOT - 1) {
      throw new Error('Runtime domain mode supports hostnames of at most 19 ASCII characters. Use pinned IPv4 mode for longer names.');
    }
    fallback = cfg.fallback;
    warnings.push('Runtime DNS mode has not been tested on PS5 hardware.');
    if (!fallback) warnings.push('No fallback IPv4 is configured; if DNS fails, the connection will fail.');
  } else {
    if (!isIPv4(cfg.address)) throw new Error('Resolve the hostname to IPv4 before creating a pinned-address ELF.');
    if (cfg.address.startsWith('127.')) {
      warnings.push("A 127.x.x.x address points to the PS5 itself, not your Linux computer. Use the server's LAN or public address.");
    }
    if (cfg.address.length <= FALLBACK_SLOT - 1) {
      fallback = cfg.address;
    } else if (offs.fallbackDisplacement != null) {
      extended = true;
      warnings.push('The extended IPv4 patch changes one instruction and has not been tested on PS5 hardware.');
    }
  }

  writeString(output, offs.hostname, HOST_SLOT, cfg.address);
  writeString(output, offs.fallback, FALLBACK_SLOT, fallback);
  if (extended) output.set(EXTENDED_DISPLACEMENT, offs.fallbackDisplacement);
  for (let i = 0; i < 32; i++) output[offs.publicKey + i] = parseInt(cfg.publicKey.slice(i * 2, i * 2 + 2), 16);

  const permitted = [
    [offs.hostname, offs.hostname + HOST_SLOT],
    [offs.fallback, offs.fallback + FALLBACK_SLOT],
    [offs.publicKey, offs.publicKey + 32],
    ...(extended ? [[offs.fallbackDisplacement, offs.fallbackDisplacement + 4]] : []),
  ];
  for (let i = 0; i < output.length; i++) {
    if (output[i] !== original[i] && !permitted.some(([start, end]) => i >= start && i < end)) {
      throw new Error('Unexpected change outside the permitted ELF ranges. No output was created.');
    }
  }
  return { bytes: output, address: cfg.address, fallback, extended, warnings, profileName: profile.name };
}
