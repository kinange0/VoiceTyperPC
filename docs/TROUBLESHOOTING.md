# Troubleshooting

Start with the log:

```powershell
Get-Content "$env:LOCALAPPDATA\VoiceTyperPC\bridge.log" -Tail 30
```

And the diagnostics helper:

```
Start Menu → VoiceTyperPC → Diagnostics
```

It prints adb devices, port 8765 state, the saved Wi-Fi endpoint, the active
reverse tunnels, the installed version, and the last log lines.

## Connection

### The app says "Offline" / "Disconnected"

1. Is the bridge running?

   ```powershell
   Get-Process VoiceTyperPCBridge
   Get-NetTCPConnection -LocalPort 8765 -State Listen
   ```

   If nothing is listening, start **Start Menu → VoiceTyperPC Bridge**.

2. Is ADB connected?

   ```powershell
   & "$env:LOCALAPPDATA\VoiceTyperPC\platform-tools\adb.exe" devices -l
   ```

   You want one line ending in `device` (not `offline`, `unauthorized`, or
   nothing).

3. If the list is empty, connect the phone by USB, unlock it, accept the RSA
   prompt, and open **Start Menu → VoiceTyperPC → Set up wireless (USB)** (the
   app's **PC Setup** button does the same). If USB is not available, open
   **Pair phone (first time) → option 2** and enter the phone's current
   **IP address & Port** from the Wireless debugging screen.

4. Wait 20 seconds. The watchdog also retries the saved `IP:5555` endpoint and
   falls back to mDNS discovery on its own.

### `unauthorized` in `adb devices`

The phone is connected but has not trusted this PC. Unlock the phone, accept the
**Allow USB debugging?** prompt, and tick **Always allow from this computer**.
If the prompt does not appear, revoke USB debugging authorizations on the phone
and reconnect.

### `offline` in `adb devices`

The old transport is stale. Kill and restart the ADB server:

```powershell
$adb = "$env:LOCALAPPDATA\VoiceTyperPC\platform-tools\adb.exe"
& $adb kill-server
& $adb start-server
& $adb devices
```

Then wait for the watchdog, or reconnect from the pairing helper.

### Set up wireless gets stuck or fails

The safest sequence is: keep the USB cable connected, unlock the phone, and
retry from **Start Menu → VoiceTyperPC → Set up wireless (USB)**. The window
re-detects automatically.

- `Wireless setup failed` with **no authorized USB phone**: the cable is
  charge-only, or the RSA prompt was not accepted.
- `Could not read the phone's Wi-Fi IP`: connect the phone to Wi-Fi before
  tapping the button.
- `Phone did not accept adb at IP:5555`: a VPN, guest Wi-Fi isolation, or a
  firewall on the phone is blocking LAN ADB.
- If the app disconnects during the switch, that is expected: `adb tcpip`
  restarts the phone's adb daemon. The app reconnects through Wi-Fi and shows
  the result.
- Still stuck? Reboot the phone, plug USB in again, and run the setup again.

### Phone rebooted and the app is offline

`adb tcpip 5555` does not survive an Android reboot. Plug USB in once, open
**Start Menu → VoiceTyperPC → Set up wireless (USB)**, and click **Set up
wireless** again. A PC reboot does not need this; the bridge reconnects from
`wireless.json`.

### The phone got a new IP address

Run the one-tap setup again over USB. The old `wireless.json` endpoint is
replaced. A DHCP reservation on the router avoids this.

### Wireless debugging port keeps changing

That is normal on Android when Wi-Fi toggles; the port is randomized. The
one-tap setup avoids that screen entirely by using the stable port 5555. If you
use the manual Wireless debugging fallback, version 1.2.0 tries the saved
endpoint first, then discovers the current port over mDNS (`adb mdns services`)
and connects automatically. Do not bookmark the old port.

### It reconnects every few seconds

Look for two bridge processes or another app using port 8765:

```powershell
Get-Process VoiceTyperPCBridge
Get-NetTCPConnection -LocalPort 8765
```

Only one process should own the port. Also check that two copies of the app are
not installed (old debug + new release). Uninstall the old package if both
appear in Android settings.

### Works on USB but not Wi-Fi

- Phone and PC must be on the same subnet (guest Wi-Fi isolation blocks ADB).
- Disable "AP isolation" / "client isolation" on the router.
- Corporate VPNs and hypervisor virtual adapters can confuse mDNS; disconnect
  them while pairing.
- Test with USB to confirm the bridge and app are healthy, then fix Wi-Fi.
- The one-tap setup requires the phone and PC to reach each other on the same
  LAN. Disable VPNs during setup, then reconnect.

## Typing

### PC Connected but nothing is typed

1. Click the target field so it has focus.
2. Confirm the app shows the text in its transcript list.
3. Check the log for `[TYPE]` errors. If `pyautogui` is blocked by an
   elevated window, run the target app at the same integrity level (both
   normal, or both administrator).
4. Some games with anti-cheat ignore synthetic keystrokes. Direct Mic is the
   fallback for those.

### Swahili characters are wrong

Keep the language on `sw-TZ` or `sw-KE`. `en-US` will transcribe Swahili
phonetically. Smart cleanup only normalizes text; it does not translate.

### A voice command was typed instead of executed

Commands are matched at the **end** of a phrase or as a standalone utterance.
Check the exact spelling in [VOICE_COMMANDS.md](VOICE_COMMANDS.md). If the
speech engine heard a different word, the command will not match.

## Android app

### The screen goes black / the app looks frozen during a test

That is usually the lock screen, not the app. Wake the phone and unlock it.
`adb shell dumpsys power | Select-String mWakefulness` should report `Awake`.
Version 1.1.1 reconnects on `visibilitychange`, so returning to the app triggers
an immediate probe.

### The app disconnects when the screen turns off

Android suspends background WebViews to save power. Options:

1. Enable **Foreground service** in the app before locking the screen.
2. Disable battery optimization for VoiceTyperPC:
   **Settings → Apps → VoiceTyperPC → Battery → Unrestricted**.
3. Keep the screen on during long dictation sessions.

The bridge still repairs ADB in the background; the app reconnects on wake.

### APK will not install: `INSTALL_FAILED_UPDATE_INCOMPATIBLE`

The installed app was signed with a different key (for example the old debug
build). Uninstall it once, then install the release APK. This is expected when
moving from 1.0 to 1.1.1.

### APK will not install: `App not installed`

- The download is incomplete — compare SHA-256 with `SHA256SUMS.txt`.
- The phone blocks unknown sources — allow the file manager.
- The package name conflicts with a work profile — uninstall the work-profile
  copy.

### Speech recognition does not start

- Grant the microphone permission.
- Make sure Google's speech service is available and the phone has a working
  network for online recognition.
- Try the other language; `sw-KE` may fall back differently.
- Reopen the app; the native `SpeechRecognizer` can get stuck after a call.

## Direct Mic / VB-CABLE

### No `CABLE Input` device

Install VB-CABLE from <https://vb-cable.com>, reboot, then restart the bridge
(Start Menu → VoiceTyperPC Bridge). The bridge probes audio devices at startup
and reports the result through `pc_status`.

### People hear silence

- In Discord/Zoom/OBS, select **CABLE Input** as the microphone.
- In VoiceTyperPC, press start in Direct Mic and confirm the level meter moves.
- Check Windows **Sound settings → Recording → CABLE Output** is enabled.
- Raise the gain slider; it is applied to the PCM samples before sending.

### Echo or double audio

Do not monitor `CABLE Input` through speakers. Use headphones, or set the app's
playback device to something other than the cable.

## Installer

### SmartScreen blocks the Setup exe

Expected: the installer is unsigned. Click **More info → Run anyway**. Verify
the SHA-256 first if the file came from the internet.

### Installer says port 8765 is busy

It stops `VoiceTyperPCBridge.exe` before replacing files. If a development
bridge (`python pc_bridge.py`) is still running, close it:

```powershell
Get-CimInstance Win32_Process |
  Where-Object { $_.CommandLine -like '*pc_bridge.py*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
```

### Autostart does not work

Check that the Startup shortcut exists:

```powershell
Get-ChildItem "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup"
```

Re-run the installer and keep the autostart task checked. Some "system
optimizer" tools disable Startup entries; allow VoiceTyperPC.

## Reset everything

1. Uninstall the PC app (Settings → Apps → VoiceTyperPC).
2. Uninstall the Android app.
3. On the phone, turn Wireless debugging off and on, then forget the PC's ADB
   authorization.
4. Reinstall both files and pair once.

The app stores only local settings (server URL, language, toggles). There is no
account to reset.
