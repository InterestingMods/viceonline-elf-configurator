# ViceOnline ELF Configurator for Linux

![ViceOnline ELF Configurator](screenshot.png)

Create a server-configured copy of the **original LeonidaLoader ELF**. Use the local browser interface or the command-line tool. The program does not contain or distribute the ELF; select your own original copy.

**Get base ELF files from Discord:** Join the [ViceOnline Discord](https://discord.gg/CgPrUcWCz) and check the `#base-elfs` channel for base ELF files (v0.6, r48 8-player, and r48 15-player variants).

## What you need

- A Linux computer with Node.js 18 or newer, or Docker with the Compose plugin.
- A base ELF file from Discord. Supported variants:
  - `LeonidaLoader_v0.6.elf` (SHA-256 `c4024da2a8e6e1958fb61c83de31e1427ddce7d9740f81f20db515cd6a8dccf0`)
  - `LeonidaLoader_r48_ViceOnline8_TEST.elf` (SHA-256 `7ed2ffac44e4620cd51a903d36a184e52c32e8abe39bb8b970dcad492bb1a097`)
  - `fLeonidaLoader_r48_15p_ViceOnline_v4.elf` (SHA-256 `d338cc97be538e7ca104e9a7a6793362c00e07bf41d4c596325fb5925da6239f`) - **15-player support, no nickname corruption (limited to 8 peers in practice)**
  - `fLeonidaLoader_r48_15p_ViceOnline_v5_FULL.elf` (SHA-256 `3789e47b31a9f9349306c115192592619b84d43a6449f858df667fd700d74290`) - **FULL 15-player support with proper peer storage relocation**
- Your ViceOnline server's **public key** and a server address reachable by the PS5. The server's `server-public.json` contains the public key. It may have `"host": null`; in that case, enter the address yourself.

Never import `server-private.pem` or publish your private key. The public key is normally 64 hexadecimal characters.

## Start the browser interface

Unzip the download, then in a terminal:

```sh
cd ViceOnline-ELF-Configurator-linux
chmod +x start.sh
./start.sh
```

Open **http://127.0.0.1:8790** in a browser on that computer. Keep the terminal open.

1. Choose the original ELF.
2. Import `server-public.json`, or paste a `viceonline:v1:` setup code. You can also enter the public key manually.
3. Enter the server's IPv4 address or hostname. For your local test, this could be your server computer's LAN address, such as `192.168.4.38`.
4. Click **Create & download ELF**. A separate copy downloads. Load it on the PS5 using your usual method.

The ELF is read, validated, and patched in your browser; it is not uploaded to a server. Hostname resolution in pinned mode uses the Linux machine's normal DNS. The local app does not know your server's private key and does not need it. The original file stays untouched.

If port 8790 is busy:

```sh
VICE_CONFIGURATOR_PORT=8791 ./start.sh
```

Then open `http://127.0.0.1:8791` instead.

### Docker alternative

From this directory:

```sh
docker compose up --build
```

Open `http://127.0.0.1:8790`. Compose publishes the web interface only on the Docker host's loopback interface. The container listens on its own interfaces so Docker can forward the port, but the supplied host mapping is restricted to localhost. Docker deployment was not tested in the environment that created this package.

On a remote VPS, keep the interface bound to the VPS's localhost and forward it over SSH from your computer, then browse locally:

```sh
ssh -L 8790:127.0.0.1:8790 YOUR_SSH_USER@YOUR_VPS
```

Do not expose the configurator's HTTP port publicly. The VPS game-server firewall rule is **UDP 30227**; it is separate from this browser interface.

## Get the server's public JSON

On the computer running the ViceOnline server, from the server's Compose project directory, run:

```sh
docker compose exec -T viceonline cat /data/server-public.json > server-public.json
```

If your Compose service has a different name, replace `viceonline` with that service name. Move this **public** JSON file to the computer running the configurator if necessary. The JSON does not always contain the public or LAN address, so check and enter the address the PS5 should use. Only use the key belonging to the server you are connecting to.

To share settings, click **Create setup code** in the browser. Another user of this app can paste the code and import the address and public key. The code contains public connection details, including the address; it is not a session password. This release does not host a public configurator website or automatically deploy the game server.

## Command-line usage

```sh
node bin/configure.mjs \
  --input /path/to/LeonidaLoader_v0.6.elf \
  --output ./LeonidaLoader_configured.elf \
  --profile ./server-public.json \
  --address 192.168.4.38
```

The output path must not already exist. `--address` can be omitted when the JSON contains the correct `host` or `address`. You can supply a public key using `--public-key HEX` instead of `--profile`, or use `--code CODE` to import a setup code.

To create a setup code without an ELF:

```sh
node bin/configure.mjs --profile ./server-public.json --address 192.168.4.38 --print-setup-code
```

Show all options with `node bin/configure.mjs --help`.

## Addresses and important limits

- **UDP port is fixed at 30227.** This tool rejects a profile with another port; it does not patch the port.
- **IPv4 address of at most 13 characters:** written to both the primary and fallback address slots. The same general configuration has been reported to connect and create a session on the user's local PS5.
- **IPv4 address of 14 or 15 characters:** the primary slot can hold it, but the fallback slot cannot. The tool redirects the fallback instruction to the primary slot and clears the original fallback. This is checked against the original instruction bytes and tested as a file transformation, but it **has not been tested on PS5 hardware**.
- **Hostname, default pinned mode:** this tool resolves the hostname on the Linux computer and writes the selected IPv4 address. It reports the chosen address. If DNS changes later, the ELF does not update. Multiple IPv4 results use the first result.
- **Hostname, experimental runtime mode:** use the browser's hostname options or `--mode domain`. The hostname must be 19 ASCII characters or shorter. The optional `--fallback IPV4` must be at most 13 characters. If no fallback is supplied, the old fallback is cleared and a failed DNS lookup will fail the connection. Runtime hostname resolution and the fallback behavior have **not been tested on PS5 hardware**.
- **IPv6, arbitrary ports, unknown loader versions, and other menus** are not supported. This configurator does not add ViceOnline to a menu that lacks it.

A LAN IP generally works only on that local network or across a correctly routed private network. A public VPS address requires an inbound provider/firewall rule for UDP 30227. A domain does not by itself bypass CGNAT. With ordinary Cloudflare DNS, use a DNS-only record for the game-server name unless you have a suitable UDP proxy product. The browser configurator cannot verify an arbitrary UDP game server's reachability.

The reported PS5 test created a local session, but actual two-PS5 multiplayer gameplay through the self-hosted server remains unverified. Keep your original ELF and do not publish the server's private key.

## Tests

Run the local automated checks using the original ELF:

```sh
VICE_TEST_ELF=/path/to/LeonidaLoader_v0.6.elf npm test
```

When the variable is absent, profile and validation tests run and ELF integration tests are skipped. These tests do not substitute for PS5 hardware testing.

The HTTP server and interface controller can also be checked with a simulated browser environment:

```sh
VICE_TEST_ELF=/path/to/LeonidaLoader_v0.6.elf npm run test:ui
```

That check uses a simulated DOM, not a real browser. A real-browser run was not available in the environment that created this package.

## Links

- **Server:** [github.com/InterestingMods/viceonline-server](https://github.com/InterestingMods/viceonline-server)
- **Discord:** [https://discord.gg/CgPrUcWCz](https://discord.gg/CgPrUcWCz)
