# Setup guide

This guide is for the two-file release:

- `VoiceTyperPC-Setup-1.2.0.exe` - installs the Windows bridge
- `VoiceTyperPC.apk` - the Android app

You do **not** need Python, Android Studio, the Android SDK, or a manual adb
installation. The installer carries its own runtime and a bundled `adb.exe`.

## Before you start

- Windows 10 or 11 (x64), per-user install, no administrator rights needed.
- Android 7.0 or newer.
- A USB **data** cable for the one-time setup. After that, both devices only
  need to be on the same Wi-Fi network.
- About 20 MB of free RAM on the PC while the bridge is running.

## Step 1 - Install the PC bridge

1. Double-click `VoiceTyperPC-Setup-1.2.0.exe`.
2. If SmartScreen shows a warning, click **More info -> Run anyway**. The
   installer is not code-signed yet, so this warning is expected.
3. Leave **"Start the bridge silently with Windows"** checked and finish.
4. The bridge starts immediately. There is no window, tray icon, or console.

Installed locations:

| Item | Path |
|------|------|
| Program | `%LOCALAPPDATA%\VoiceTyperPC` |
| Log | `%LOCALAPPDATA%\VoiceTyperPC\bridge.log` |
| Saved Wi-Fi endpoint | `%LOCALAPPDATA%\VoiceTyperPC\wireless.json` |
| Startup shortcut | `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup` |
| Start Menu group | `VoiceTyperPC` |

Silent install, for advanced users:

```powershell
.\VoiceTyperPC-Setup-1.2.0.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART /TASKS=autostart
```

## Step 2 - Install the Android app

1. Copy `VoiceTyperPC.apk` to the phone (USB, Google Drive, Nearby Share, ...).
2. Open the file and allow **Install unknown apps** for the file manager if
   Android asks.
3. If Android warns that an app from an unknown source is blocked, open the
   settings link in the dialog and allow the file manager you are using.

### Upgrading

Versions 1.1.0 and newer use the same release signing key, so the APK installs
over the old one and keeps its settings. If you still have the old 1.0 debug
build, uninstall it once first.

## Step 3 - USB once, then Wi-Fi

This is the recommended setup. It takes about 30 seconds and needs no pairing
code. The PC has a small setup window that detects the phone by itself.

1. On the phone, enable Developer options:
   **Settings -> About phone -> tap Build number seven times**.
2. Open **Settings -> System -> Developer options -> USB debugging** and turn
   it on.
3. On the PC, open **Start Menu -> VoiceTyperPC -> Set up wireless (USB)**.
   The installer also offers to open it on the final page.
4. Connect the phone to the PC with a USB **data** cable and unlock the phone.
5. Tap **Allow** on the **Allow USB debugging?** prompt. The window updates by
   itself to **USB phone detected**; there is no refresh button.
6. Click **Set up wireless**. Keep the cable connected while it works.
7. When the window says **Wireless ready at 192.168.x.x:5555**, unplug the USB
   cable. The app reconnects through Wi-Fi by itself.

You can also run the same setup from the phone: open the app, go to **PC Setup**,
wait for **PC Connected**, and tap **Set up wireless automatically**.

What the PC does behind the button:

1. reads the phone's `wlan0` IPv4 address over USB;
2. runs `adb tcpip 5555` (this restarts the phone's adb daemon);
3. runs `adb connect IP:5555` and waits for the phone to authorize;
4. re-applies `adb reverse tcp:8765 tcp:8765` on the Wi-Fi transport;
5. saves `IP:5555` in `wireless.json` for the next bridge start.

The phone's existing ADB key is reused, so there is no six-digit pairing code.
Only the `IP:port` is saved; the ADB private key never leaves the PC.

### If the setup window is not available

Run `pair_phone.bat -Wireless` from the install folder, or use the phone's
**PC Setup** button. If the phone is not detected, check the cable (charge-only
cables do not work), unlock the phone, and accept the RSA prompt. Then run
**Start Menu -> VoiceTyperPC -> Diagnostics**.

## After the one-tap setup

- **PC reboot or bridge restart:** reconnects to the saved `IP:5555`
  automatically and re-applies the reverse tunnel.
- **Wi-Fi drop or phone sleeps:** the bridge retries every 20 seconds and the
  app retries on its own. No cable is needed.
- **Phone reboot:** Android turns the TCP listener off at boot. Connect USB once
  and tap **Set up wireless automatically** again.
- **New IP address from the router:** connect USB once and run the setup again.
  The old address is replaced in `wireless.json`.

## Manual fallback - Android Wireless debugging

Use this only if USB setup is impossible. Both devices must be on the same
Wi-Fi network.

1. On the phone, open **Settings -> System -> Developer options -> Wireless
   debugging** and turn it on.
2. Tap **Pair device with pairing code**. The phone shows an IP:port and a
   6-digit code.
3. On the PC, open **Start Menu -> VoiceTyperPC -> Pair phone (first time)**.
4. Choose option **1**, enter the pairing IP:port, then the 6-digit code.
5. Accept the RSA prompt on the phone.

The bridge reads the phone's current wireless-debugging port automatically and
re-applies the tunnel. Android may rotate that port after Wi-Fi changes; the
bridge also searches for the phone over mDNS, but a manual reconnect can be
needed after a phone reboot.

### If the app cannot connect

1. On the phone, open the **Wireless debugging** main screen and note
   **IP address & Port** (not the pairing dialog).
2. On the PC, run **Pair phone (first time)** again and choose option **2**
   (Connect), then enter that IP:port.
3. Wait up to 20 seconds. The bridge watchdog re-applies the tunnel on its own.

## USB-only mode

No Wi-Fi? A cable works for normal use too:

1. Connect the phone to the PC with a USB data cable.
2. Enable **Developer options -> USB debugging**.
3. Accept the RSA prompt on the phone.
4. Open the app. `adb reverse` works over USB exactly as it does over Wi-Fi.

Do not tap the wireless setup button if you want to stay on USB.

## Security note about Wi-Fi ADB

The one-tap setup enables the phone's adb daemon on TCP port 5555. That port is
reachable on your local network, but logins still require an ADB key that the
phone already authorized (normally the PC you used for the USB setup). The PC
bridge itself still listens only on `127.0.0.1:8765`; WebSocket traffic travels
inside the reverse tunnel.

To stop listening on TCP, reboot the phone or run `adb usb` from the PC. If you
do not want a LAN ADB port, use USB-only mode or the manual Wireless debugging
fallback.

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

- The PC bridge runs a 20-second watchdog. It first tries the saved
  `IP:5555` endpoint, then mDNS, and re-applies
  `adb reverse tcp:8765 tcp:8765`.
- The app closes zombie sockets, retries with exponential backoff (capped at
  10 attempts / ~3 minutes), polls `Network.getStatus()` while offline, and
  reconnects immediately when the network returns or the screen wakes.
- Once connected again, only a small status pill changes. The app does not
  reload or jump around.

If it still does not recover, see [TROUBLESHOOTING.md](TROUBLESHOOTING.md).

## Update

1. Run the new Setup exe. It upgrades in place and keeps the autostart option.
2. Install the new APK over the old one (same signing key).
3. The saved Wi-Fi endpoint is kept; no re-setup is normally required.

## Uninstall

PC:

- **Settings -> Apps -> VoiceTyperPC -> Uninstall**, or the Start Menu
  **Uninstall VoiceTyperPC** shortcut.
- Silent: `%LOCALAPPDATA%\VoiceTyperPC\unins000.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART`

Android:

- Long-press the app icon -> **App info -> Uninstall**.
- Optionally turn off Wireless debugging when you no longer need it.

## Privacy

- The bridge listens only on `127.0.0.1:8765`; it is not reachable from the
  LAN.
- Text and audio stay between your phone and your PC.
- No account, telemetry, analytics, or cloud relay.
- The Android app declares `INTERNET`, `ACCESS_NETWORK_STATE`, and microphone
  permissions only.
