# Development checkpoint

This project is a standalone configurator. It does not include the game server, original ELF, or an automatic VPS installer. Start with `README.md` for user-facing setup.

## Architecture

- `public/core.mjs`: shared validation, public profile/setup-code format, and ELF patching. No dependencies.
- `public/app.mjs`, `index.html`, `styles.css`: local browser interface. The ELF stays in the browser. The only network request made by the interface is to the local `/api/resolve` endpoint when a hostname is resolved in pinned mode.
- `src/server.mjs`: localhost HTTP server for the interface and system-DNS lookup. The Node app does not receive ELF contents.
- `bin/configure.mjs`: headless CLI using the same patching core and exclusive output creation.
- `test/test.mjs`: unit and real-original-ELF integration checks. `test/ui.test.mjs`: local HTTP and simulated-DOM interface checks. Neither is a PS5 test.
- `Dockerfile` and `compose.yaml`: optional deployment; Docker was unavailable in the original build environment, so container execution has not been verified.

## Supported ELF

Only the original `LeonidaLoader_v0.6.elf` with SHA-256 `c4024da2a8e6e1958fb61c83de31e1427ddce7d9740f81f20db515cd6a8dccf0`, size 15,808,504 bytes, is supported. The exact hash and original bytes are checked before any patch. Do not assume the offsets apply to other binaries or versions.

File offsets, including NUL space:

| Item | File offset | Slot length |
| --- | --- | --- |
| Primary hostname/address string | `0x4a3e51` | 20 bytes |
| Fallback IPv4 string | `0x4a6385` | 14 bytes |
| X25519 server public key | `0x4e7e40` | 32 bytes |
| Fallback `lea rsi` instruction | `0x16119` | 7 bytes |

The ELF's relevant LOAD mapping is file offset = virtual address + `0x4000`. The fallback `lea` at VA `0x12119` originally contains `48 8d 35 65 02 49 00`, targeting VA `0x4a2385` (the fallback string). The primary string is at VA `0x49fe51`. For a numeric IPv4 longer than 13 characters, the core changes only the four-byte RIP-relative displacement at file offset `0x1611c` to `31 dd 48 00`, redirecting the fallback `inet_pton` argument to the primary string. It clears the original fallback slot. The transformation is verified by byte tests and disassembly, but **has not been tested on PS5 hardware**. This patch is for numeric IP mode; do not redirect an IPv4 parser to a domain string.

The current PS5 loader uses UDP `30227`; this tool rejects other ports. In runtime domain mode, the primary hostname is at most 19 ASCII bytes. The optional fallback remains a separate IPv4 string up to 13 characters; if omitted, the fallback string is cleared so the deleted original server is not used. Runtime DNS and empty-fallback behavior require PS5 testing.

## Profile

Import the server's `server-public.json` (which can have a null host), or a `viceonline:v1:` plus base64url-encoded JSON setup code. The generated setup code includes the selected public address, public key, port, mode, and optional fallback. It never includes the server's private key. A future HTTPS interface may represent a code as a `#vo=` fragment, but no hosted public website is included in this project.

## Known open work

1. Exercise the packaged UI in a real Linux browser and build/run the Docker option.
2. Test the newly generated ELF on PS5 for normal IPv4, long IPv4, and runtime DNS modes; test two real consoles connecting, creating/joining a session, and gameplay.
3. If further loader versions are requested, validate each exact build and register independent offsets and tests. Do not guess based on filenames.
4. Integrate profile/code generation into a server installer if desired. Confirm the advertised address and test UDP reachability externally; detecting an IP locally does not prove the service is publicly reachable.
