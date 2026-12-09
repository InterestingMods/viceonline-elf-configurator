import { GAME_PORT, isIPv4, makeSetupCode, normalizeAddress, normalizePublicKey,
  parseSetupCode, patchElf, readProfile, detectElfProfile } from './core.mjs';

const $ = (id) => document.getElementById(id);
const form = $('form');
const status = $('status');
let revision = 0;

function showStatus(message, error = false) {
  status.hidden = false;
  status.classList.toggle('error', error);
  status.textContent = message;
}
function currentMode() { return document.querySelector('input[name="mode"]:checked').value; }
function fields() {
  return { address: normalizeAddress($('address').value), publicKey: normalizePublicKey($('public-key').value),
    port: GAME_PORT, mode: currentMode(), fallback: currentMode() === 'domain' ? $('fallback').value.trim() : '' };
}
function updateMode() { $('fallback-group').hidden = currentMode() !== 'domain'; }
function applyProfile(profile) {
  const parsed = readProfile(profile);
  if (parsed.address) $('address').value = parsed.address;
  $('public-key').value = parsed.publicKey;
  document.querySelector(`input[name="mode"][value="${parsed.mode}"]`).checked = true;
  $('fallback').value = parsed.fallback;
  if (parsed.mode === 'domain') $('advanced').open = true;
  updateMode();
  revision++;
  showStatus(parsed.address ? 'Server details imported. Choose the original ELF and create your copy.' :
    'Public key imported. Enter the server’s reachable address above.');
}

for (const element of document.querySelectorAll('#elf, #address, #public-key, #fallback, input[name="mode"]')) {
  element.addEventListener('input', () => { revision++; updateMode(); });
  element.addEventListener('change', () => { revision++; updateMode(); });
}
$('elf').addEventListener('change', () => {
  $('file-name').textContent = $('elf').files[0]?.name || 'No file selected';
});
$('copy-command').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('ssh-command').textContent);
    showStatus('Command copied. Run it on your VPS and paste the output below.');
  } catch {
    showStatus('Could not copy. Select the command above and copy manually.', true);
  }
});

async function sha256(bytes) {
  if (!globalThis.crypto?.subtle) return null;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function resolvePinned(profile) {
  if (profile.mode !== 'pinned' || isIPv4(profile.address)) return { profile, note: '' };
  const response = await fetch(`/api/resolve?name=${encodeURIComponent(profile.address)}`, { cache: 'no-store' });
  const result = await response.json();
  if (!response.ok || !result.addresses?.length) throw new Error(result.error || 'The hostname could not be resolved to IPv4.');
  const resolved = normalizeAddress(result.addresses[0]);
  if (!isIPv4(resolved)) throw new Error('The DNS response did not contain a usable IPv4 address.');
  const multiple = result.addresses.length > 1 ? ' The first of multiple IPv4 addresses was selected.' : '';
  return { profile: { ...profile, address: resolved }, note:
    `Resolved ${profile.address} to ${resolved}.${multiple} This ELF pins that IP; DNS changes will not update it.` };
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = $('generate');
  button.disabled = true;
  const startedAtRevision = revision;
  try {
    const file = $('elf').files[0];
    if (!file) throw new Error('Choose the original LeonidaLoader ELF first.');
    const { profile, note } = await resolvePinned(fields());
    showStatus('Checking the original ELF and preparing a configured copy…');
    const result = await patchElf(new Uint8Array(await file.arrayBuffer()), profile, sha256);
    const hash = await sha256(result.bytes);
    if (revision !== startedAtRevision) throw new Error('Settings changed while preparing the file. Create it again.');
    const filenames = { r48: 'fLeonidaLoader_r48_ViceOnline.elf', r48_15p: 'fLeonidaLoader_r48_15p_ViceOnline.elf', v06: 'fLeonidaLoader_v0.6.1.elf' };
    const filename = filenames[result.profileName] || 'fLeonidaLoader_configured.elf';
    const url = URL.createObjectURL(new Blob([result.bytes], { type: 'application/octet-stream' }));
    const link = document.createElement('a');
    link.href = url; link.download = filename; document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    const details = [`Created ${filename}`, `Server: ${result.address}:${GAME_PORT}/UDP`, ...(hash ? [`Output SHA-256: ${hash}`] : [])];
    if (note) details.push(note);
    details.push(...result.warnings);
    details.push('The original file was not changed. Confirm the loader on PS5 hardware.');
    showStatus(details.join('\n'));
  } catch (error) { showStatus(error.message || 'Could not create the ELF.', true); }
  finally { button.disabled = false; }
});

