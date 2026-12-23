# Architecture

VoiceTyperPC has two processes on two devices:

1. **Android app** — captures speech, recognizes text, renders the UI, and
   streams JSON (and optional PCM audio) to `localhost:8765`.
2. **Windows bridge** — a frozen Python asyncio server that receives those
   messages, types text with `pyautogui`, and sends short acknowledgements.

The missing link is `adb reverse`, which maps the phone's `localhost:8765` to
the PC's `127.0.0.1:8765` over an authorized ADB connection.

## Data flow

```mermaid
sequenceDiagram
    participant U as User
    participant A as Android app
    participant ADB as adb reverse tunnel
    participant B as Windows bridge
    participant W as Focused Windows app

    U->>A: Hold mic, speak
    A->>A: SpeechRecognizer → text
    A->>A: Voice commands + smart cleanup
    A->>ADB: {"type":"text", ...}
    ADB->>B: WebSocket frame
    B->>B: parse, guard against loops
    B->>W: pyautogui.write(text)
    B-->>ADB: {"type":"ack"} / {"type":"pong"}
    ADB-->>A: acknowledgement
    A->>A: update latency + status pill
```

### Why `adb reverse`

A normal phone→PC WebSocket would need the PC's LAN IP, a firewall rule, and a
stable port. `adb reverse tcp:8765 tcp:8765` instead creates a loopback
listener on the phone that forwards to the PC over the existing ADB transport.
Benefits:

- The app always connects to `ws://localhost:8765`, on Wi-Fi or USB.
- The bridge binds only to `127.0.0.1`; nothing is exposed to the LAN.
- No Windows firewall prompt and no router configuration.

The trade-off is that ADB must stay connected. The watchdog exists to make that
invisible.

## Components

### Android app (`android/`)

- **Capacitor 8 + React 19 + TypeScript + Vite** — one WebView, no native UI
  framework, no emulator requirement.
- **`useVoiceBridgeController.ts`** — connection lifecycle, heartbeat,
  reconnect state machine, speech capture, Direct Mic streaming.
- **`voiceBridge.ts`** — Capacitor plugin bindings for Android speech
  recognition, audio capture, foreground service, and clipboard.
- **`voiceCommands.ts`** — local command matching and cleanup; no network call
  is needed to recognize a command.
- **`store/voiceSlice.ts`** — Redux Toolkit state for connection, transcript,
  settings, and notices.
- **`@capacitor/network` 8.0.1** — network status events. Its Android
  implementation emits an event on every capability change, so the app
  deduplicates `offline → online` transitions before forcing a reconnect.

### Windows bridge (`pc/pc_bridge.py`)

- **asyncio + websockets** — one server on `127.0.0.1:8765`.
- **Lazy imports** — `pyautogui`, `pyperclip`, and `sounddevice` load on first
  use, keeping idle memory near 20 MB.
- **Typing guards** — ignores its own synthetic keystrokes and prevents
  duplicate sends.
- **Single-instance guard** — a second launch exits if port 8765 is busy.
- **`--setup-wireless`** - opens the PC-side Tk window that auto-detects a USB
  phone and switches it to Wi-Fi without opening the Android app.
- **Tkinter** - bundled into the frozen EXE only for the setup window; the
  background bridge does not create a GUI.
- **Silent runtime** - PyInstaller windowed build; all child processes use
  `CREATE_NO_WINDOW`; diagnostics go to `bridge.log`.
- **ADB watchdog** - every 20 seconds:
  1. list authorized ADB devices, preferring the saved wireless transport;
  2. if none, reconnect the saved `IP:5555` endpoint from `wireless.json`;
  3. if that fails, query `adb mdns services` for
     `_adb-tls-connect._tcp` and connect to the phone's current
     wireless-debugging port;
  4. re-apply `adb reverse tcp:8765 tcp:8765` when the target changes or the
     tunnel is missing.
- **One-tap Wi-Fi setup** - a PC-side window (`--setup-wireless`) detects USB
  automatically and can also be triggered from the app. It reads `wlan0` over
  USB, runs `adb tcpip 5555`, connects to `IP:5555`, re-applies the reverse
  tunnel, and saves only the endpoint (never an ADB key) in `wireless.json`.
- **mDNS throttling** - the same endpoint is not retried more than once every
  30 seconds, so a sleeping phone does not cause a busy loop.

### Installer (`pc/pc_installer/`)

- **PyInstaller** freezes the bridge into `VoiceTyperPCBridge.exe` (windowed,
  no console). The spec bundles the PortAudio DLLs needed by `sounddevice`.
- **Inno Setup** builds a per-user installer with:
  - the frozen bridge and bundled `adb.exe`;
  - a Startup shortcut (optional, on by default);
  - Start Menu entries for pairing, USB-to-Wi-Fi setup, diagnostics, guide, and
    uninstall;
  - a pre-install step that stops an older bridge holding port 8765.
- No UAC prompt: installs under `%LOCALAPPDATA%`.

## USB -> Wi-Fi setup

The one-tap flow is deliberately the same no-root workflow used by scrcpy
front-ends:

1. Open **Start Menu -> VoiceTyperPC -> Set up wireless (USB)**, or use the
   phone's **PC Setup** button.
2. The bridge reads the phone's `wlan0` IPv4 address **before** restarting
   `adbd`; some phones drop the transport immediately after `tcpip`.
3. `adb tcpip 5555` restarts the daemon. The USB socket and its reverse tunnel
   disappear.
4. The bridge retries `adb connect IP:5555`, then waits for the serial to become
   authorized.
5. It re-applies `adb reverse tcp:8765 tcp:8765` on the Wi-Fi transport and
   makes that transport the preferred one.
6. The endpoint is written to `%LOCALAPPDATA%\VoiceTyperPC\wireless.json`. Only
   `IP:port` is stored.
7. The app reconnects to `localhost:8765` through the new tunnel and reads the
   ready state from `pc_status`.

The bridge cannot survive a phone reboot's `adbd` mode reset without root:
after a phone reboot the user plugs USB once and taps the button again. A PC
reboot is handled automatically from `wireless.json`.

## Reconnect state machine

The app and bridge heal independently. Either side can recover the link.

### App side

```mermaid
stateDiagram-v2
    [*] --> Disconnected
    Disconnected --> Connecting: user taps Connect / auto-start
    Connecting --> Connected: WebSocket open + hello sent
    Connecting --> Backoff: error / 12 s timeout
    Connected --> Backoff: socket closed / 30 s no pong
    Backoff --> Connecting: timer (1 s, 2 s, 4 s … max 30 s)
    Backoff --> Parked: 10 attempts reached (~3 min)
    Parked --> Connecting: network returns / screen wakes / manual tap
    Connected --> OfflineWait: network lost
    OfflineWait --> Connecting: 4 s status probe sees network
```

- **Connect timeout:** 12 seconds. A half-open TCP connection cannot hang the
  UI forever.
- **Heartbeat:** ping every 10 seconds; if no frame (including pong) arrives for
  30 seconds, the socket is treated as dead and closed.
- **Backoff:** `min(30 s, 1 s × 2^(n−1))`, jittered ±15%, capped at 10
  attempts.
- **After the cap:** the app parks. It does not retry forever with no network.
  A real network return, visibility resume, or manual tap re-arms it.
- **Offline probe:** while `connected=false`, call `Network.getStatus()` every
  4 seconds. Some Android builds deliver the last capability callback before
  Wi-Fi is validated, so waiting for another event can deadlock.
- **Dedupe:** remember `wasConnected` and the previous transport type before
  updating refs. A capabilities change on an already-connected Wi-Fi link does
  not trigger a reconnect. Only a real offline→online edge, or a transport
  change (Wi-Fi ↔ cellular/USB), does.
- **Visibility:** returning to the foreground probes the socket immediately
  instead of waiting for the 30-second heartbeat timeout.

### Bridge side

```mermaid
stateDiagram-v2
    [*] --> Serving
    Serving --> Serving: WebSocket connected
    Serving --> Repair: 20 s watchdog
    Repair --> Serving: authorized device found + reverse applied
    Repair --> Repair: no device (throttled mDNS, 30 s per endpoint)
```

The bridge never terminates because the phone disappeared. It keeps serving
`127.0.0.1:8765` and repairs the tunnel when the phone comes back. This is what
makes the reconnect invisible: the app may reconnect to the same local port
while the underlying ADB transport has changed.

## Protocol summary

Text and control messages are JSON. Direct Mic audio is sent as binary WebSocket
frames containing 16 kHz, 16-bit little-endian, mono PCM. See
[PROTOCOL.md](PROTOCOL.md) for the full schema.

## Direct Mic path

1. The native layer captures PCM with Android `AudioRecord`.
2. JavaScript applies the pre-amp gain **in place** to the PCM bytes (the
   native stream bypasses the Web Audio graph, so a Web Audio gain node would
   have no effect).
3. Frames are sent as binary WebSocket messages.
4. The bridge writes them to the selected output device (for example
   `CABLE Input`) with `sounddevice`.
5. VB-CABLE exposes that device to Discord/Zoom/OBS as a microphone.

The bridge detects `CABLE Input` at startup and reports it through
`pc_status`. VB-CABLE itself is optional and is never redistributed.

## Failure handling

| Failure | Detected by | Recovery |
|---------|-------------|----------|
| Phone leaves Wi-Fi | Socket close / no pong | App backoff; bridge watchdog reconnects ADB |
| Wireless-debugging port rotates | `adb devices` loses target | Bridge mDNS discovery + `adb connect` |
| `adb reverse` lost | Next text send fails | Watchdog re-applies every 20 s |
| PC sleeps / bridge restarts | Socket close | App retries; bridge restarts at logon |
| App in background | Android may suspend WebView | Foreground service keeps the session alive (optional) |
| Stale half-open socket | 30 s heartbeat timeout | App closes and reconnects |
| Wi-Fi validated late | No further network event | 4 s `Network.getStatus()` probe |
| Duplicate network events | Plugin emits on every capability change | Offline→online dedupe |

## Resource profile

Measured on the reference machine (Pentium G2020T, 6 GB RAM, Windows 10 IoT):

- Bridge idle: ~19.6 MB private bytes, ~28.5 MB working set.
- Idle CPU: near zero; watchdog work every 20 seconds.
- Installer: ~13.7 MB; APK: ~3.2 MB.
- No Electron, no Docker, no emulator, no Android Studio.
