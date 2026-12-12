# Setup guide

This guide is for the two-file release:

- `VoiceTyperPC-Setup-1.1.1.exe` — installs the Windows bridge
- `VoiceTyperPC.apk` — the Android app

You do **not** need Python, Android Studio, the Android SDK, or a manual adb
installation. The installer carries its own runtime and a bundled `adb.exe`.

## Before you start

- Windows 10 or 11 (x64), per-user install, no administrator rights needed.
- Android 7.0 or newer.
- Both devices on the same Wi-Fi network, or a USB data cable.
- About 20 MB of free RAM on the PC while the bridge is running.

## Step 1 — Install the PC bridge

1. Double-click `VoiceTyperPC-Setup-1.1.1.exe`.
2. If SmartScreen shows a warning, click **More info → Run anyway**. The
   installer is not code-signed yet, so this warning is expected.
3. Leave **"Start the bridge silently with Windows"** checked and finish.
4. The bridge starts immediately. There is no window, tray icon, or console.

Installed locations:

| Item | Path |
|------|------|
| Program | `%LOCALAPPDATA%\VoiceTyperPC` |
| Log | `%LOCALAPPDATA%\VoiceTyperPC\bridge.log` |
| Startup shortcut | `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup` |
| Start Menu group | `VoiceTyperPC` |

Silent install, for advanced users:

```powershell
.\VoiceTyperPC-Setup-1.1.1.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART /TASKS=autostart
```

## Step 2 — Install the Android app

1. Copy `VoiceTyperPC.apk` to the phone (USB, Google Drive, Nearby Share, …).
2. Open the file and allow **Install unknown apps** for the file manager if
   Android asks.
3. If Android warns that an app from an unknown source is blocked, open the
   settings link in the dialog and allow the file manager you are using.

### Upgrading from version 1.0

Version 1.0 was debug-signed. Version 1.1.1 uses a new release key, so Android
cannot upgrade it in place. Uninstall the old app first, then install the new
APK. Your phone-side settings (server URL, language) are local and will need to
be selected again.

## Step 3 — Pair the phone once

Both devices must be on the same Wi-Fi network.

1. On the phone, enable Developer options:
   **Settings → About phone → tap Build number seven times**.
2. Open **Settings → System → Developer options → Wireless debugging** and
   turn it on.
3. Tap **Pair device with pairing code**. The phone shows an IP:port and a
   6-digit code.
4. On the PC, open **Start Menu → VoiceTyperPC → Pair phone (first time)**.
5. Choose option **1**, enter the pairing IP:port, then the 6-digit code.
6. Accept the **Allow USB debugging?** RSA prompt on the phone.
7. Open the VoiceTyperPC app. It should show **PC Connected** within a few
   seconds.

The bridge reads the phone's current wireless-debugging port automatically.
Android rotates that port after Wi-Fi changes; you do **not** need to re-pair
every time.

### If the app cannot connect

1. On the phone, open the **Wireless debugging** main screen and note
   **IP address & Port** (not the pairing dialog).
2. On the PC, run **Pair phone (first time)** again and choose option **2**
   (Connect), then enter that IP:port.
3. Wait up to 20 seconds. The bridge watchdog also searches for the phone over
   mDNS and re-applies the tunnel on its own.

## USB alternative

No Wi-Fi? Use a data cable:

1. Connect the phone to the PC with a USB data cable.
2. Enable **Developer options → USB debugging**.
3. Accept the RSA prompt on the phone.
4. Open the app. `adb reverse` works over USB exactly as it does over Wi-Fi.

## Using the app

### Voice-to-Text

1. Select the language: **Kiswahili**, **Swahili/Sheng**, or **English**.
2. Choose **Push-to-Talk** or **Hands-Free**.
3. Put the cursor in any Windows text field.
4. Hold the circle and speak, then release. The text is typed on the PC.

### Direct Mic

Direct Mic sends the phone microphone to a Windows audio device, for calls or
streaming. It requires the free **VB-CABLE** driver:

1. Download it from <https://vb-cable.com> and install it.
2. Reboot Windows.
3. In the target app (Discord, Zoom, OBS, Teams), select **CABLE Input** as the
   microphone.
4. In VoiceTyperPC, open **Direct Mic** and press start.

VB-CABLE is **not** bundled because its license does not allow integration into
another installer.

### Voice commands

Say a command at the end of a phrase, or on its own:

| Kiswahili | English | Action |
|-----------|---------|--------|
| futa yote / safisha yote | clear all | Delete everything |
| futa neno / futa | backspace / delete | Delete last word |
| mstari mpya | new line | Insert a new line |
| tuma sasa | press enter | Submit / Enter |
| nukta | period | Insert `.` |
| mkato / koma | comma | Insert `,` |
| alama ya swali | question mark | Insert `?` |

Full list: [`VOICE_COMMANDS.md`](VOICE_COMMANDS.md).

## Auto-reconnect behaviour

You should not need to touch anything after a Wi-Fi drop:

- The PC bridge runs a 20-second watchdog. It finds the phone over mDNS,
  reconnects adb, and re-applies `adb reverse tcp:8765 tcp:8765`.
- The app closes zombie sockets, retries with exponential backoff (capped at
  10 attempts / ~3 minutes), polls `Network.getStatus()` while offline, and
  reconnects immediately when the network returns or the screen wakes.
- Once connected again, only a small status pill changes. The app does not
  reload or jump around.

If it still does not recover, see [TROUBLESHOOTING.md](TROUBLESHOOTING.md).

## Update

1. Run the new Setup exe. It upgrades in place and keeps the autostart option.
2. Install the new APK over the old one (same signing key).
3. No re-pairing is normally required.

## Uninstall

PC:

- **Settings → Apps → VoiceTyperPC → Uninstall**, or the Start Menu
  **Uninstall VoiceTyperPC** shortcut.
- Silent: `%LOCALAPPDATA%\VoiceTyperPC\unins000.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART`

Android:

- Long-press the app icon → **App info → Uninstall**.
- Optionally turn off Wireless debugging when you no longer need it.

## Privacy

- The bridge listens only on `127.0.0.1:8765`; it is not reachable from the
  LAN.
- Text and audio stay between your phone and your PC.
- No account, telemetry, analytics, or cloud relay.
- The Android app declares `INTERNET`, `ACCESS_NETWORK_STATE`, and microphone
  permissions only.
