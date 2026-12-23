# Building from source

The release was built on Windows 10 with the same toolchain described here:
`mise` for runtimes, `uv` for Python, `scoop` for CLI tools, and `bun` for the
web build. No global `pip install` is required.

## Toolchain

| Tool | Version used | Install |
|------|--------------|---------|
| Python | 3.15.2 (3.11+ works) | `mise use -g python@3.15` |
| uv | 0.13.x | `scoop install uv` or the official installer |
| JDK | Temurin 21 | `mise use -g java@21` |
| Node | 22+ | `mise use -g node@22` |
| Bun | 1.4.x | `scoop install bun` |
| Android SDK | platform 36, build-tools 35.0.0 | `scoop install android-clt` |
| Inno Setup | 6.x / 7.x | `scoop install extras/inno-setup` |
| Git | 2.5x | `scoop install git` |

Set the Android environment once per shell:

```powershell
$env:JAVA_HOME = (mise where java)
$env:ANDROID_HOME = "$env:USERPROFILE\scoop\apps\android-clt\current"
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
```

Install SDK packages:

```powershell
sdkmanager --install "platform-tools" "platforms;android-36" "build-tools;35.0.0"
```

> If `build-tools\36.0.0` exists but contains only an `.installer` stub, use
> `build-tools\35.0.0` for `aapt2`/`apksigner`, or reinstall the package. The
> Gradle build itself works with the installed platform.

## PC bridge and installer

```powershell
git clone https://github.com/kinange0/VoiceTyperPC.git
cd VoiceTyperPC\pc

# Isolated Python environment; never install into the global interpreter.
uv venv .venv
uv pip install -r requirements-pc.txt pyinstaller

# adb is not committed. Download platform-tools and copy these four files:
#   adb.exe, AdbWinApi.dll, AdbWinUsbApi.dll, NOTICE.txt
# into pc\platform-tools\
# https://developer.android.com/tools/releases/platform-tools

powershell -NoProfile -ExecutionPolicy Bypass -File .\pc_installer\build_installer.ps1
```

Output:

```
pc\dist\installer\VoiceTyperPC-Setup-1.2.0.exe
```

The build script:

1. reads the version from `pc_installer\VoiceTyperPC.iss`;
2. freezes `pc_bridge.py` with PyInstaller (windowed, PortAudio DLLs bundled);
3. compiles the Inno Setup script;
4. stops any installed bridge holding port 8765 before replacing files.

### Version bump

Edit `pc_installer\VoiceTyperPC.iss`:

```iss
#define MyAppVersion "1.1.2"
```

The output filename follows that value.

### Portable test run

```powershell
.\.venv\Scripts\python.exe .\pc_bridge.py
```

The frozen exe is at `dist\pyinstaller\VoiceTyperPCBridge\VoiceTyperPCBridge.exe`.
Test it before building the installer.

## Android APK

```powershell
cd ..\android
bun install
bun run test          # 12 node:test unit tests
bun run lint          # tsc --noEmit
bun run build         # Vite production bundle
bunx cap sync android
cd android
.\gradlew.bat assembleRelease --no-daemon --max-workers=2
```

Output:

```
android\app\build\outputs\apk\release\app-release.apk
```

`--max-workers=2` keeps Gradle usable on a 2-core / 6 GB machine. The first
build downloads Gradle, the Android Gradle Plugin, and dependencies; later
builds take 3–5 minutes.

### Release signing

Signing is optional for local debug builds and required for updates that
install over an existing release.

1. Create a keystore **once** and back it up offline:

   ```powershell
   keytool -genkeypair -v -keystore android\android\voicetyper-release.jks `
     -alias voicetyper -keyalg RSA -keysize 2048 -validity 10000 `
     -storetype JKS
   ```

2. Create `android\android\keystore.properties` from the repository root
   (ignored by git):

   ```properties
   storeFile=voicetyper-release.jks
   storePassword=YOUR_STORE_PASSWORD
   keyAlias=voicetyper
   keyPassword=YOUR_KEY_PASSWORD
   ```

3. Build. `app/build.gradle` reads the file when present and falls back to an
   unsigned release build when it is absent.

> Losing this keystore means you cannot publish an in-place update to an
> already-installed app. Keep a copy in a password manager and an offline disk.
> Never commit the `.jks` file or `keystore.properties`.

### Version bump

In `android\android\app\build.gradle`:

```gradle
versionCode 3
versionName "1.1.2"
```

`versionCode` must increase for every published APK.

### Gradle network settings

`android\android\gradle.properties` contains conservative timeouts for slow or
flaky DNS:

```properties
org.gradle.jvmargs=-Xmx1536m -Djava.net.preferIPv4Stack=true
systemProp.org.gradle.internal.http.connectionTimeout=60000
systemProp.org.gradle.internal.http.socketTimeout=180000
systemProp.org.gradle.internal.repository.max.retries=6
systemProp.org.gradle.internal.repository.initial.backoff=1000
```

Remove them only if your network is reliable; they do not affect the app.

## Release checklist

1. Bump `versionCode` / `versionName` and the Inno Setup version.
2. Run tests and `bun run lint`.
3. Build the signed APK and the Setup exe.
4. Install both on the reference devices and verify:
   - fresh install;
   - in-place upgrade;
   - USB debugging -> **Set up wireless** -> unplug -> WebSocket stays alive;
   - PC bridge restart -> saved `IP:5555` reconnects without USB;
   - Wi-Fi off → on → automatic reconnect (exactly one disconnect, one reconnect);
   - screen off → on → reconnect;
   - 45 seconds idle with no flapping.
5. Copy artifacts to `release/`:

   ```
   release/VoiceTyperPC-Setup-1.2.0.exe
   release/VoiceTyperPC.apk
   release/QUICKSTART.txt
   release/VOICE_COMMANDS.md
   ```

6. Regenerate `release/SHA256SUMS.txt`:

   ```powershell
   cd release
   Get-ChildItem VoiceTyperPC-Setup-*.exe, VoiceTyperPC.apk |
     ForEach-Object { "$((Get-FileHash $_.Name -Algorithm SHA256).Hash)  $($_.Name)" } |
     Set-Content SHA256SUMS.txt -Encoding ascii
   ```

7. Create the tag and GitHub release:

   ```powershell
   git tag -a v1.2.0 -m "VoiceTyperPC 1.2.0"
   git push origin main --tags
   gh release create v1.2.0 `
     release/VoiceTyperPC-Setup-1.2.0.exe `
     release/VoiceTyperPC.apk `
     release/QUICKSTART.txt `
     release/VOICE_COMMANDS.md `
     release/SHA256SUMS.txt `
     --title "VoiceTyperPC 1.2.0" `
     --notes-file CHANGELOG.md
   ```

## GitHub Actions

| Workflow | Trigger | What it does |
|----------|---------|--------------|
| `ci.yml` | push / PR | Tests, type-check, web build, debug APK artifact |
| `release.yml` | manual dispatch | Signed APK, PC installer, optional GitHub Release |

The release workflow is deliberately manual until the Android signing secrets
are added to the repository. A manual run needs an existing tag (for example
`v1.2.0`). Check `publish` to create or update that GitHub Release, or leave it
unchecked to build and download the artifacts without publishing. Without the
secrets, the Android job stops with **Refuse unsigned release**; it will not
publish an unsigned APK.

Configure these repository secrets for signed releases:

| Secret | Value |
|--------|-------|
| `ANDROID_KEYSTORE_BASE64` | `[Convert]::ToBase64String([IO.File]::ReadAllBytes("android\android\voicetyper-release.jks"))` |
| `ANDROID_KEYSTORE_PASSWORD` | `storePassword` |
| `ANDROID_KEY_ALIAS` | `keyAlias` |
| `ANDROID_KEY_PASSWORD` | `keyPassword` |

After the four secrets exist, restore tag-triggered releases by adding this
under `on:` in `.github/workflows/release.yml`:

```yaml
  push:
    tags:
      - 'v*'
```

A locally built, signed release from the `release/` folder is always valid; that
is how 1.2.0 shipped.

## Reproducibility notes

- `bun.lock` is committed; use `bun install --frozen-lockfile` in CI.
- `android\android\gradle\wrapper\gradle-wrapper.jar` is committed so the
  wrapper works without a local Gradle install.
- `platform-tools` binaries are **not** committed. The build expects them in
  `pc\platform-tools\`; CI downloads the official ZIP.
- The release keystore is never committed. The APK's signing certificate
  SHA-256 for 1.2.0 is
  `50127de6df8c68c0fb2c30caf4fd92a987c062bc3013361778b9e1b4d920661c`.
