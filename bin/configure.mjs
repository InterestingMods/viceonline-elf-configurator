#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { promises as dns } from 'node:dns';
import { readFile, open, unlink } from 'node:fs/promises';
import { GAME_PORT, isIPv4, makeSetupCode, parseSetupCode, patchElf, readProfile } from '../public/core.mjs';

const usage = `ViceOnline ELF Configurator (original LeonidaLoader v0.6 only)

Create an ELF:
  node bin/configure.mjs --input original.elf --output configured.elf \\
    --profile server-public.json --address 192.168.4.38

Create a portable setup code without an ELF:
  node bin/configure.mjs --profile server-public.json --address 192.168.4.38 --print-setup-code

Options:
  --profile PATH       Import publicKey, host/address, and port from public JSON
  --code CODE          Import a viceonline:v1: setup code instead of --profile
  --address ADDRESS    Server IPv4 or hostname; overrides imported host
  --public-key HEX     64-character public key; overrides imported publicKey
  --mode pinned|domain Pinned is default; domain stores a short runtime hostname
  --fallback IPV4      Optional <=13-character fallback for runtime domain mode
  --input PATH         Exact original v0.6 ELF (not modified)
  --output PATH        New output path; existing files are never overwritten
  --print-setup-code   Print a setup code containing only public details
  --help               Show this help

In pinned mode, hostnames are resolved now and the resulting IPv4 is stored.
Runtime domain and the extended patch for IPv4s longer than 13 characters
are experimental and have not been validated on PS5 hardware.`;

function parseArguments(args) {
  const result = {};
  const flags = new Set(['--print-setup-code', '--help']);
  const values = new Set(['--profile', '--code', '--address', '--public-key', '--mode', '--fallback', '--input', '--output']);
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (!flags.has(key) && !values.has(key)) throw new Error(`Unknown option: ${key}`);
    if (key in result) throw new Error(`Option supplied more than once: ${key}`);
    if (flags.has(key)) { result[key] = true; continue; }
    if (i + 1 >= args.length || args[i + 1].startsWith('--')) throw new Error(`Missing value for ${key}`);
    result[key] = args[++i];
  }
  if (result['--profile'] && result['--code']) throw new Error('Use either --profile or --code, not both.');
  return result;
}

async function main() {
  const args = parseArguments(process.argv.slice(2));
  if (args['--help']) { console.log(usage); return; }
  let source = {};
  if (args['--profile']) {
    const file = await readFile(args['--profile']);
    if (file.length > 16384) throw new Error('Public profile exceeds 16 KiB.');
    source = JSON.parse(file.toString('utf8'));
    if (!source || typeof source !== 'object' || Array.isArray(source)) throw new Error('Invalid public profile.');
    // Validate before overrides so private key material cannot be silently accepted.
    source = readProfile(source);
  } else if (args['--code']) {
    source = parseSetupCode(args['--code']);
  }
  const profile = readProfile({ ...source,
    ...(args['--address'] ? { address: args['--address'] } : {}),
    ...(args['--public-key'] ? { publicKey: args['--public-key'] } : {}),
    ...(args['--mode'] ? { mode: args['--mode'] } : {}),
    ...(args['--fallback'] ? { fallback: args['--fallback'] } : {}),
    port: source.port ?? GAME_PORT,
  });
  if (!profile.address) throw new Error('A reachable server address is required; use --address.');
  if (profile.mode === 'pinned' && !isIPv4(profile.address)) {
    const name = profile.address;
    const results = await dns.lookup(name, { family: 4, all: true, verbatim: true });
    if (!results.length) throw new Error('No IPv4 address found for the hostname.');
    profile.address = results[0].address;
    console.error(`Resolved ${name} to ${profile.address}. DNS changes will not update the configured ELF.`);
    if (results.length > 1) console.error('Multiple IPv4 addresses were found; the first was selected.');
  }
  if (args['--print-setup-code']) { console.log(makeSetupCode(profile)); return; }
  if (!args['--input'] || !args['--output']) throw new Error('Specify both --input and --output.');
  const original = await readFile(args['--input']);
  const sha256 = async (bytes) => createHash('sha256').update(bytes).digest('hex');
  const result = await patchElf(original, profile, sha256);
  // Exclusive creation also refuses to overwrite the original or follow an existing output symlink.
  let output;
  try { output = await open(args['--output'], 'wx', 0o600); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error('Output path already exists; choose a new filename.');
    throw error;
  }
  try { await output.writeFile(result.bytes); await output.close(); }
  catch (error) { try { await output.close(); } catch {} try { await unlink(args['--output']); } catch {} throw error; }
  console.log(`Created: ${args['--output']}`);
  console.log(`Server: ${result.address}:${GAME_PORT}/UDP`);
  console.log(`Output SHA-256: ${await sha256(result.bytes)}`);
  for (const warning of result.warnings) console.log(`Warning: ${warning}`);
  console.log('Original ELF was not changed. PS5 hardware validation is still required.');
}

main().catch((error) => { console.error(`Error: ${error.message}`); process.exitCode = 1; });
