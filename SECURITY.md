# Security policy

## Supported versions

| Version | Supported |
|---------|-----------|
| 1.1.x | Yes |
| 1.0.x | No (debug build; upgrade to 1.1.1) |

## Design

VoiceTyperPC is a local bridge between one Android phone and one Windows PC.

- The bridge binds **only** to `127.0.0.1:8765`. It does not listen on the LAN
  interface and does not open a firewall port.
- The phone reaches the bridge through `adb reverse tcp:8765 tcp:8765`, over an
  ADB transport the user authorized on the phone with an RSA prompt.
- WebSocket traffic is plaintext inside the loopback/ADB tunnel. TLS would add
  no value there: the traffic never leaves the two devices, and ADB already
  provides an authenticated, encrypted transport.
- The app sends only the text/audio the user explicitly dictates or streams.
  There is no analytics, telemetry, account, or cloud relay.
- Settings are stored locally on the phone. Android backup is disabled.

## Threat model

| Threat | Mitigation |
|--------|------------|
| Another LAN device connects to the bridge | Bridge is bound to loopback; no LAN listener |
| Unauthorized PC uses the phone's ADB | Phone requires RSA authorization per PC |
| Malware on the PC injects keystrokes | Out of scope: the bridge runs with the user's own privileges |
| Malware on the phone reads the microphone | Out of scope: Android app sandbox and OS permissions apply |
| Stolen APK is modified and redistributed | APK is signed; verify the certificate SHA-256 |
| Tampered installer | Compare SHA-256 with `release/SHA256SUMS.txt`; installer is not code-signed |
| Secrets leak through git | Keystore, `keystore.properties`, `local.properties`, and `.env*` are ignored |

## Release integrity

Version 1.1.1 artifacts:

```
SHA-256 (Setup)  E23E701DCBFD1AB87F9BA185C5B668C48F99C95AC914A94737047839B7A94B8F
SHA-256 (APK)    F3B5659B4E398081BA22186D2508C3A3F0D8296F8B4ECC6596B3B7B32B1030B7
APK signer       50127de6df8c68c0fb2c30caf4fd92a987c062bc3013361778b9e1b4d920661c
```

Verify the APK signer with the Android build-tools:

```powershell
apksigner verify --print-certs VoiceTyperPC.apk
```

The installer is unsigned. SmartScreen warnings are expected; verify the hash
before running it.

## Reporting a vulnerability

Please use GitHub's **private vulnerability reporting** on this repository
(Security → Advisories → Report a vulnerability). Do not open a public issue for
an active vulnerability.

Include:

- the version and device/Windows build;
- a description of the impact;
- reproduction steps or a proof of concept;
- whether the issue is in the app, the bridge, or the installer.

You can expect an acknowledgement within a few days. There is no bug bounty.

## Secrets

The repository must never contain:

- `voicetyper-release.jks` or any other keystore;
- `keystore.properties` / `local.properties`;
- `.env` files with real values;
- ADB private keys (`adbkey`).

If a secret is committed by accident, rotate it, remove it from history, and
treat any released artifact signed with it as compromised.
