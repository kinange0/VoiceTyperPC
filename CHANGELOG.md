# Changelog

All notable changes to VoiceTyperPC are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions use
[Semantic Versioning](https://semver.org/).

## [1.2.0] — 2026-12-13

One-tap USB -> Wi-Fi setup. Plug the phone in once, tap one button in the app,
then unplug and keep working wirelessly.

### Added

- **PC-side one-click wireless setup.** **Start Menu -> VoiceTyperPC -> Set up
  wireless (USB)** opens a small window that detects an authorized USB phone
  automatically and enables **Set up wireless**. It reads `wlan0`, runs
  `adb tcpip 5555`, connects to `IP:5555`, re-applies
  `adb reverse tcp:8765 tcp:8765`, and shows when it is safe to unplug.
- **One-tap wireless setup from the app.** The **Set up wireless
  automatically** button in the **PC Setup** tab uses the same bridge workflow
  over the existing reverse tunnel.
- **Saved Wi-Fi endpoint.** The bridge persists only `IP:port` in
  `%LOCALAPPDATA%\VoiceTyperPC\wireless.json` and reconnects automatically after
  a PC reboot or bridge restart. mDNS remains the fallback.
- **Wireless status in the app.** `pc_status` now carries additive
  `wirelessReady`, `wirelessEndpoint`, `wirelessState`, and `wirelessMessage`
  fields. The setup button shows pending, ready, and error states.
- **Start-menu fallback.** `Set up wireless (USB)` runs the same workflow
  without opening the app (`pair_phone.bat -Wireless`).
- **Protocol tests.** Coverage for the new `setup_wireless` envelope and the
  wireless status fields.

### Changed

- `versionCode 3`, `versionName 1.2.0`; installer version `1.2.0`.
- `PC Setup` now documents USB debugging as the primary setup instead of
  Android Wireless debugging. The old pairing flow remains as a manual fallback.
- The ADB watchdog prefers the transport that already carries the reverse
  tunnel, so unplugging USB does not move the tunnel back to a dead transport.
- Uninstall removes `wireless.json`.

### Fixed

- A bridge restart could report `wirelessState: "saved"` even after adb had
  already reconnected; the state now turns `ready` once the tunnel is applied.
- Wireless setup now reads the phone's IP **before** `adb tcpip`, matching the
  scrcpy-GUI workflow and avoiding devices that drop USB immediately.

## [1.1.1] — 2026-12-12

The first public two-file release: one Setup exe for Windows, one APK for
Android, upgraded in place from the original app.

### Added

- **PC auto-recovery.** The bridge now rediscovers the phone over mDNS, connects
  to the current wireless-debugging port, and re-applies
  `adb reverse tcp:8765 tcp:8765` from a 20-second watchdog. A manual re-pair is
  no longer required after Wi-Fi drops or a port rotation.
- **App auto-recovery.** Exponential backoff (1 s → 30 s, capped at 10 attempts
  / ~3 minutes), 12-second connect timeout, 30-second liveness timeout,
  immediate probe on `visibilitychange`, and a 4-second `Network.getStatus()`
  poll while offline.
- **Network-event deduplication.** `@capacitor/network` emits events for every
  capability change; the app now reconnects only on a real offline→online edge
  or a transport-type change. This removes the reconnect flap and the
  full-screen “refresh” feeling.
- **Calm UI.** Connection state is shown in a compact, fixed-height status pill
  with a small spinner. Auto-reconnects no longer push a toast or move the page.
- **Direct Mic gain.** The pre-amp slider is applied to the native 16-bit PCM
  before sending, so it works with the `AudioRecord` path.
- **Release signing.** `versionCode 2`, `versionName 1.1.1`, signed with the new
  release key. `minSdk 24`, `targetSdk 36`.
- **One-click installer.** `VoiceTyperPC-Setup-1.1.1.exe` bundles Python, adb,
  the bridge, pairing and diagnostics helpers, and an optional autostart.
- **Documentation and CI.** Full setup, architecture, protocol, build, and
  troubleshooting guides; GitHub Actions for tests, builds, and tagged releases.

### Changed

- Rewrote the in-app **PC Setup** guide for the two-file flow. It no longer
  tells users to install Python or download `pc_bridge.py` manually.
- `adb_command` timeout increased from 6 s to 10 s so slow wireless hand-offs do
  not produce false failures.
- Stopping the app's foreground service now stops the notification cleanly.
- Android backup is disabled (`allowBackup=false`) so local server settings are
  not silently restored onto another device.

### Fixed

- ADB tunnel was not re-applied after the phone reconnected on a new port.
- The app could park at `connected=false` after the final network callback,
  because Android delivered it before Wi-Fi validation. The offline probe fixes
  this.
- Repeated `onCapabilitiesChanged` events caused unnecessary socket churn.
- Notification stop action left a stale foreground-service state.
- Layout shift in the status strip when an error line appeared.

### Security

- Bridge remains bound to `127.0.0.1:8765` only.
- Release keystore and `keystore.properties` are excluded from git.
- No telemetry, analytics, or cloud relay.

### Known limitations

- The Windows installer is not code-signed; SmartScreen may warn on first run.
- VB-CABLE is required for Direct Mic and is not bundled (license restriction).
- Upgrading from the 1.0 debug APK requires a one-time uninstall.

## [1.0.0] — 2026-11-17

- Initial private build: Android dictation UI, Python bridge, wireless ADB
  tunnel, Swahili/English speech, push-to-talk and hands-free modes.
