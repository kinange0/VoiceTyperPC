# Contributing

Thanks for taking a look at VoiceTyperPC. This project is small on purpose:
one Python bridge, one Capacitor app, no server.

## Ground rules

1. **Do not change port `8765`** or the WebSocket envelope schema without a
   documented migration. Existing phones and bridges must keep working.
2. **Do not commit secrets.** The release keystore, `keystore.properties`,
   `local.properties`, and real `.env` files are ignored. Keep it that way.
3. **Keep the PC side light.** No Electron, no bundled runtime larger than
   necessary, no always-on polling faster than the 20-second watchdog.
4. **Use the isolated toolchain.** `uv` for Python, `bun` for the web build,
   `mise`/`scoop` for runtimes and CLI tools. Never `pip install` globally.
5. **Explain user-visible changes.** Update `CHANGELOG.md` and, if setup
   changes, `docs/SETUP.md`.

## Development setup

See [docs/BUILDING.md](docs/BUILDING.md) for the full toolchain. Short version:

```powershell
# PC
cd pc
uv venv .venv
uv pip install -r requirements-pc.txt
.\.venv\Scripts\python.exe .\pc_bridge.py

# Android
cd ..\android
bun install
bun run test
bun run lint
bun run build
bunx cap sync android
```

The bridge expects `pc\platform-tools\adb.exe`; download official
platform-tools if you need to test the tunnel.

## Tests

```powershell
cd android
bun run test    # node:test: protocol, voice commands, Redux slice
bun run lint    # tsc --noEmit
```

For manual testing, verify at minimum:

- fresh install and in-place upgrade;
- pairing over Wi-Fi;
- Wi-Fi off → on → automatic reconnect (one disconnect, one reconnect);
- screen off → on → reconnect;
- 45 seconds idle with no reconnect flap;
- typing into Notepad and a browser field;
- Direct Mic only if VB-CABLE is installed.

## Commit style

Use short imperative subjects with a scope:

```
feat(android): probe network status while offline
fix(pc): re-apply adb reverse after port change
docs: document the two-file setup
chore(release): bump to 1.1.1
```

Keep commits focused. Do not mix formatting-only changes with behavior changes.

## Pull requests

- Describe the user-visible problem and the fix.
- List the devices/Windows versions you tested.
- Include the exact reconnect/typing test results for connection changes.
- Confirm no secrets or build outputs are included.
- Update docs and the changelog for user-facing changes.

## Code layout

| Area | Path |
|------|------|
| Bridge | `pc/pc_bridge.py` |
| Installer | `pc/pc_installer/` |
| App UI | `android/src/` |
| Native Android | `android/android/app/src/main/` |
| Docs | `docs/` |
| Release assets | `release/` |

## License

By contributing, you agree that your contribution may be distributed with the
project under the terms described in the README. No open-source license is
granted for redistribution or commercial derivatives.
