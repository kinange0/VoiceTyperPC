<div align="center">

# VoiceTyperPC

### Speak into your phone. The words appear on your Windows PC.

**Wireless voice typing and Direct Mic audio bridge for Android → Windows.**

No cloud. No Python install. No Android Studio. Two files.

[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20%2B%20Android%207%2B-2b6cb0?style=flat-square)](#compatibility)
[![Release](https://img.shields.io/badge/release-v1.2.0-f6b64b?style=flat-square)](../../releases)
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
- **One-tap USB to Wi-Fi** - open the PC setup window, plug in once; it detects
  the phone and enables one button. The bridge switches ADB to Wi-Fi, saves only
  `IP:5555`, and re-applies the reverse tunnel. The phone's PC Setup tab has the
  same button.
- **Self-healing connection** - after the one-time setup the bridge reconnects
  to the saved Wi-Fi endpoint, falls back to mDNS, and re-applies
  `adb reverse` every 20 seconds. The app caps its retry loop, detects network
  hand-offs, probes while offline, and reconnects as soon as Wi-Fi returns.
- **USB fallback** - ADB works over USB too, no Wi-Fi required.
- **Local only** — the bridge listens on `127.0.0.1:8765`; nothing is exposed
  to the LAN or the internet.

## Download

The current release is **v1.2.0**.

| File | For | Size |
|------|-----|------|
| [`VoiceTyperPC-Setup-1.2.0.exe`](release/VoiceTyperPC-Setup-1.2.0.exe) | Windows PC | 16.4 MB |
| [`VoiceTyperPC.apk`](release/VoiceTyperPC.apk) | Android phone | 3.2 MB |
| [`QUICKSTART.txt`](release/QUICKSTART.txt) | Printable setup guide | 4.5 KB |
| [`SHA256SUMS.txt`](release/SHA256SUMS.txt) | Integrity check (Setup + APK) | 179 B |

Verify a download on Windows:

```powershell
Get-FileHash .\VoiceTyperPC-Setup-1.2.0.exe -Algorithm SHA256
Get-FileHash .\VoiceTyperPC.apk -Algorithm SHA256
```

Compare the output with [`release/SHA256SUMS.txt`](release/SHA256SUMS.txt).

> **Upgrading from 1.0 (debug build)?** Uninstall the old app once. The signing
> key changed in 1.1.1, so Android cannot upgrade the old APK in place. Versions
> 1.1.x upgrade normally to 1.2.0.

## Quick start

### 1. Install the PC bridge

Double-click `VoiceTyperPC-Setup-1.2.0.exe`, keep **"Start the bridge silently
with Windows"** checked, and finish. If SmartScreen appears, choose **More info
→ Run anyway** (the installer is not code-signed yet).

- Installs to `%LOCALAPPDATA%\VoiceTyperPC`
- Logs to `%LOCALAPPDATA%\VoiceTyperPC\bridge.log`
- Starts now and at every logon — no console window

### 2. Install the Android app

Copy `VoiceTyperPC.apk` to the phone and open it. Allow **Install unknown apps**
for the file manager if Android asks.

### 3. USB once, then Wi-Fi

1. On the phone: **Settings -> About phone -> tap Build number 7 times**.
2. **Settings -> System -> Developer options -> USB debugging -> On**.
3. On the PC: **Start Menu -> VoiceTyperPC -> Set up wireless (USB)**. Plug in
   a USB **data** cable, unlock the phone, and tap **Allow** on the RSA prompt.
4. The window detects the phone and enables **Set up wireless**. Click it.
   Keep the cable connected.
5. When it says **Wireless ready**, unplug the cable. The app reconnects over
   Wi-Fi on its own.

The installer offers the same window on its final page. No pairing code is
needed. The PC saves only `IP:5555` and re-applies
`adb reverse tcp:8765 tcp:8765` on the Wi-Fi transport. From then on, a PC
restart or Wi-Fi drop heals automatically. After a phone reboot, plug USB once
and run the one-tap setup again.

Full instructions, USB-only mode, the manual Wireless debugging fallback, and
uninstall steps: **[docs/SETUP.md](docs/SETUP.md)**.

## How it works

```mermaid
flowchart LR
    Mic[Phone microphone] --> App[VoiceTyperPC Android<br/>speech recognition + UI]
    App -->|WebSocket JSON / PCM<br/>localhost:8765| Tunnel[ADB reverse tunnel]
    Tunnel --> Bridge[VoiceTyperPC bridge<br/>Python, no console]
    Bridge -->|pyautogui| Field[Focused Windows app]
    Bridge -->|sounddevice| Cable[VB-CABLE<br/>Direct Mic - optional]
    Watchdog[20 s watchdog] -->|saved Wi-Fi endpoint<br/>mDNS fallback<br/>adb reverse| Tunnel
```

The phone never connects to the PC directly. `adb reverse tcp:8765 tcp:8765`
makes the phone's `localhost:8765` point at the bridge on the PC. That is why
the app works over Wi-Fi and USB with the same address, and why no firewall
rule is needed.

The bridge is deliberately boring: one asyncio WebSocket server, a one-tap ADB
switch to Wi-Fi, lazy imports for typing/audio so idle memory stays low, and a
watchdog that repairs the ADB tunnel without a console window.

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
│   ├── pair_phone.*         One-time pairing / USB-to-Wi-Fi helper
│   └── diagnose.*           Support bundle helper
├── docs/                    Setup, architecture, protocol, building
├── release/                 Signed APK + Setup exe + checksums
└── .github/workflows/       CI and release workflows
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
| [docs/SETUP.md](docs/SETUP.md) | End-user setup, USB-to-Wi-Fi, pairing fallback, uninstall |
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
| Wireless setup did not finish | Keep USB connected, unlock the phone, tap **Set up wireless** again |
| Phone rebooted and Wi-Fi ADB stopped | Plug USB once and run the one-tap setup again |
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
