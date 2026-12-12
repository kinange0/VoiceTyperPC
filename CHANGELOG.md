# Changelog

All notable changes to VoiceTyperPC are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions use
[Semantic Versioning](https://semver.org/).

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
