<div align="center">

# VoiceTyperPC

### Speak into your phone. The words appear on your Windows PC.

**Wireless voice typing and Direct Mic audio bridge for Android → Windows.**

No cloud. No Python install. No Android Studio. Two files.

[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20%2B%20Android%207%2B-2b6cb0?style=flat-square)](#compatibility)
[![Release](https://img.shields.io/badge/release-v1.1.1-f6b64b?style=flat-square)](../../releases)
[![Protocol](https://img.shields.io/badge/WebSocket-127.0.0.1%3A8765-22c55e?style=flat-square)](docs/PROTOCOL.md)
[![RAM](https://img.shields.io/badge/idle%20RAM-~20%20MB-8b5cf6?style=flat-square)](#why-it-stays-light)

[Download](#download) · [Quick start](#quick-start) · [How it works](#how-it-works) · [Documentation](#documentation) · [Build from source](#build-from-source)

<img src="docs/screenshots/android-typer.jpg" width="360" alt="VoiceTyperPC Android app showing PC Connected status, push-to-talk mic, and language choices" />

</div>

---

## What it is

VoiceTyperPC turns an Android phone into a wireless microphone and dictation
remote for a Windows PC. The phone does the speech recognition; the PC bridge
types the text into whatever window has focus. Everything travels over a
private ADB tunnel on the local network — no account, no cloud relay, no
subscription.

It was built for low-spec machines: a Pentium-class CPU with 6 GB of RAM is
enough. The PC side idles at roughly **20 MB of RAM** with near-zero CPU.

### Highlights

- **Real-time voice typing** — hold the big mic button, speak, release; the
  text is typed into the active Windows field.
- **Kiswahili and English** — `sw-TZ`, `sw-KE`, and `en-US` speech engines.
- **Natural voice commands** — say *"futa yote"*, *"mstari mpya"*, *"tuma
  sasa"*, *"new line"*, *"clear all"* and more. Commands are matched locally,
  so they work even when smart cleanup is off.
- **Smart cleanup** — optional filler-word removal, punctuation, and
  Shonglish normalization.
- **Direct Mic mode** — stream the phone microphone into a Windows audio
  device (Discord, Zoom, OBS, Teams). Requires the free VB-CABLE driver; it is
  **not** bundled because its license forbids redistribution.
- **Self-healing connection** — the bridge rediscovers the phone over mDNS and
  re-applies `adb reverse` every 20 seconds. The app caps its retry loop,
  detects network hand-offs, probes while offline, and reconnects as soon as
  Wi-Fi returns.
- **USB fallback** — ADB works over USB too, no Wi-Fi required.
- **Local only** — the bridge listens on `127.0.0.1:8765`; nothing is exposed
  to the LAN or the internet.

## Download

The current release is **v1.1.1**.

| File | For | Size |
|------|-----|------|
| [`VoiceTyperPC-Setup-1.1.1.exe`](release/VoiceTyperPC-Setup-1.1.1.exe) | Windows PC | 13.7 MB |
| [`VoiceTyperPC.apk`](release/VoiceTyperPC.apk) | Android phone | 3.2 MB |
| [`QUICKSTART.txt`](release/QUICKSTART.txt) | Printable setup guide | 3.4 KB |
| [`SHA256SUMS.txt`](release/SHA256SUMS.txt) | Integrity check (Setup + APK) | 160 B |

Verify a download on Windows:

```powershell
Get-FileHash .\VoiceTyperPC-Setup-1.1.1.exe -Algorithm SHA256
Get-FileHash .\VoiceTyperPC.apk -Algorithm SHA256
```

Compare the output with [`release/SHA256SUMS.txt`](release/SHA256SUMS.txt).

> **Upgrading from 1.0 (debug build)?** Uninstall the old app once. The signing
> key changed in 1.1.1, so Android cannot upgrade the old APK in place.

## Quick start

### 1. Install the PC bridge

Double-click `VoiceTyperPC-Setup-1.1.1.exe`, keep **"Start the bridge silently
with Windows"** checked, and finish. If SmartScreen appears, choose **More info
→ Run anyway** (the installer is not code-signed yet).

- Installs to `%LOCALAPPDATA%\VoiceTyperPC`
- Logs to `%LOCALAPPDATA%\VoiceTyperPC\bridge.log`
- Starts now and at every logon — no console window

### 2. Install the Android app

Copy `VoiceTyperPC.apk` to the phone and open it. Allow **Install unknown apps**
for the file manager if Android asks.

### 3. Pair once

Both devices must be on the same Wi-Fi network.

1. On the phone: **Settings → About phone → tap Build number 7 times**.
2. **Settings → System → Developer options → Wireless debugging → On**.
3. Tap **Pair device with pairing code**; note the IP:port and 6-digit code.
4. On the PC: **Start Menu → VoiceTyperPC → Pair phone (first time)** and enter
   both values. Accept the RSA prompt on the phone.
5. Open the app. It connects to `ws://localhost:8765` through the ADB tunnel.

That is the only manual pairing. After this, the PC watchdog rediscovers the
phone whenever Wi-Fi returns, and the app reconnects on its own.

Full instructions, USB mode, and uninstall steps: **[docs/SETUP.md](docs/SETUP.md)**.

## How it works

```mermaid
flowchart LR
    Mic[Phone microphone] --> App[VoiceTyperPC Android<br/>speech recognition + UI]
    App -->|WebSocket JSON / PCM<br/>localhost:8765| Tunnel[ADB reverse tunnel]
    Tunnel --> Bridge[VoiceTyperPC bridge<br/>Python, no console]
    Bridge -->|pyautogui| Field[Focused Windows app]
    Bridge -->|sounddevice| Cable[VB-CABLE<br/>Direct Mic - optional]
    Watchdog[20 s watchdog] -->|mDNS discovery<br/>adb reverse| Tunnel
```

The phone never connects to the PC directly. `adb reverse tcp:8765 tcp:8765`
makes the phone's `localhost:8765` point at the bridge on the PC. That is why
the app works over Wi-Fi and USB with the same address, and why no firewall
rule is needed.

The bridge is deliberately boring: one asyncio WebSocket server, lazy imports
for typing/audio so idle memory stays low, and a watchdog that repairs the ADB
tunnel without a console window.

More detail: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** and
**[docs/PROTOCOL.md](docs/PROTOCOL.md)**.

## Repository layout

```
.
├── android/                 Capacitor + React app (the phone UI)
│   ├── src/                 TypeScript source
│   └── android/             Native Android project (Gradle)
├── pc/                      Windows side
│   ├── pc_bridge.py         WebSocket bridge + ADB watchdog
│   ├── pc_installer/        PyInstaller spec + Inno Setup script
│   ├── pair_phone.*         One-time pairing helper
│   └── diagnose.*           Support bundle helper
├── docs/                    Setup, architecture, protocol, building
├── release/                 Signed APK + Setup exe + checksums
└── .github/workflows/       CI and tagged-release automation
```

## Compatibility

| Component | Requirement |
|-----------|-------------|
| Windows | Windows 10 or 11, x64. No admin rights required. |
| Android | Android 7.0+ (API 24). Tested on Pixel 7a. |
| Network | Phone and PC on the same Wi-Fi, **or** a USB data cable. |
| PC runtime | None — the installer bundles everything. |
| Direct Mic | VB-CABLE (optional, installed separately). |

## Why it stays light

- The PC side is a frozen Python bridge, not Electron. ~20 MB idle RAM.
- ADB child processes are launched with `CREATE_NO_WINDOW`; no cmd flashes.
- The Android app is a single Capacitor WebView, no emulator or Android Studio
  required to build it.
- The bridge imports `pyautogui`, `pyperclip`, and `sounddevice` lazily, only
  when the first keystroke or audio frame arrives.
- The reconnect loop is capped at 10 attempts (~3 minutes) and then parks until
  the network, screen, or user re-arms it — it never spins forever.

## Build from source

Prerequisites: Python 3.11+, [uv](https://docs.astral.sh/uv/), Node 22+,
[Bun](https://bun.sh/), JDK 21, Android SDK (platform 36 + build-tools 35+),
Inno Setup 6/7, and PyInstaller.

```powershell
# PC installer
cd pc
uv venv .venv
uv pip install -r requirements-pc.txt pyinstaller
# put adb.exe + DLLs in pc\platform-tools\, then:
powershell -NoProfile -ExecutionPolicy Bypass -File .\pc_installer\build_installer.ps1

# Android APK
cd ..\android
bun install
bun run lint
bun run build
bunx cap sync android
cd android
.\gradlew.bat assembleRelease
```

Release signing is configured through `android/keystore.properties` (never
committed). CI uses repository secrets. Step-by-step instructions, including
the keystore and iOS-free build notes: **[docs/BUILDING.md](docs/BUILDING.md)**.

## Documentation

| Document | Contents |
|----------|----------|
| [docs/SETUP.md](docs/SETUP.md) | End-user setup, pairing, USB mode, uninstall |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Components, watchdog, reconnect state machine |
| [docs/PROTOCOL.md](docs/PROTOCOL.md) | WebSocket envelopes and PCM framing |
| [docs/BUILDING.md](docs/BUILDING.md) | Reproducible PC and Android builds, signing, CI |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | Symptom → fix table |
| [docs/VOICE_COMMANDS.md](docs/VOICE_COMMANDS.md) | Swahili/English command reference |
| [CHANGELOG.md](CHANGELOG.md) | Version history |
| [SECURITY.md](SECURITY.md) | Threat model and reporting |

## Troubleshooting at a glance

| Symptom | First thing to check |
|---------|----------------------|
| App says **Offline** | Is the bridge running? `Get-Process VoiceTyperPCBridge` |
| PC Connected but no typing | Click the target field; check `bridge.log` |
| Reconnects every few seconds | Another device is fighting for port 8765 |
| Wireless debugging port changed | The bridge rediscovers it; wait 20 s or re-pair |
| SmartScreen warning | Expected — the installer is unsigned |
| Direct Mic has no sound | Install VB-CABLE and reboot; select `CABLE Input` |

More: **[docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)**.

## Security and privacy

- The bridge binds **only** to `127.0.0.1`, reached through an authorized ADB
  tunnel. There is no listening LAN port.
- Audio and text never leave the phone/PC pair. There is no analytics,
  telemetry, account, or cloud relay.
- ADB access is protected by the phone's RSA authorization prompt.
- The release APK is signed; the Setup exe is not code-signed yet.

See **[SECURITY.md](SECURITY.md)** for the full threat model.

## License

Source is published for transparency and personal use. No open-source license
is granted for redistribution or commercial derivatives. The signed APK and
Setup exe may be used free of charge. Third-party components keep their own
licenses (see `pc/platform-tools/NOTICE.txt` for ADB).

---

<div align="center">

Made for people who think faster than they type.

</div>
