# WebSocket protocol

The phone and the bridge speak a small JSON protocol over
`ws://127.0.0.1:8765`, reached through `adb reverse tcp:8765 tcp:8765`.

The protocol is intentionally stable: the port and envelope shapes must not
change in a patch release. New optional fields may be added; existing fields
must keep their meaning.

## Connection

1. The bridge listens on `127.0.0.1:8765` (loopback only).
2. The app opens a WebSocket to `ws://localhost:8765`.
3. On open, the app sends a `hello` envelope.
4. The bridge replies with `ack`.
5. The app sends `ping` every 10 seconds. The bridge replies with `pong`.
6. Text and commands flow until the socket closes.

There is no authentication layer inside the WebSocket. Security comes from the
loopback binding plus the phone's ADB RSA authorization.

## Envelope types

All JSON messages have a `type` string and a millisecond Unix `timestamp`.
Unknown types must be ignored for forward compatibility.

### `hello` (app → bridge)

Sent once per connection.

```json
{
  "type": "hello",
  "device": "android-pixel-7a",
  "mode": "typer",
  "language": "sw-TZ",
  "timestamp": 1765533600123
}
```

| Field | Type | Notes |
|-------|------|-------|
| `device` | string | Human-readable device label |
| `mode` | `"typer"` \| `"mic"` | Active bridge mode |
| `language` | `"sw-TZ"` \| `"sw-KE"` \| `"en-US"` | Speech engine |

### `text` (app → bridge)

A finalized or interim transcript.

```json
{
  "type": "text",
  "text": "Habari za asubuhi",
  "language": "sw-TZ",
  "final": true,
  "timestamp": 1765533601456
}
```

The bridge types only `final: true` messages, minus any command suffix that was
already stripped by the app. Interim messages are used for UI preview.

### `command` (app → bridge)

A local voice command that is not attached to text.

```json
{
  "type": "command",
  "command": "new_line",
  "timestamp": 1765533602789
}
```

Command values:

| Value | Effect |
|-------|--------|
| `backspace_word` | Delete the previous word |
| `clear_all` | Select all and delete |
| `new_line` | Press Enter |
| `submit_enter` | Press Enter (submit) |
| `punctuation_period` | Type `.` |
| `punctuation_comma` | Type `,` |
| `punctuation_question` | Type `?` |

### `mode` (app → bridge)

Switches the active path without reconnecting.

```json
{ "type": "mode", "mode": "mic", "timestamp": 1765533603900 }
```

`mic` enables binary PCM handling; `typer` ignores audio frames.

### `setup_wireless` (app → bridge)

One-tap USB -> Wi-Fi switch, sent over the existing reverse tunnel. The bridge
runs `adb tcpip 5555`, connects to the phone's Wi-Fi IP, re-applies the reverse
tunnel, and persists the endpoint.

```json
{ "type": "setup_wireless", "timestamp": 1765533604000 }
```

The socket may close while `adbd` restarts. The bridge still finishes the
switch; the app reconnects automatically through the new Wi-Fi transport.

### `ping` (app → bridge)

```json
{ "type": "ping", "timestamp": 1765533605000 }
```

### `ack` (bridge → app)

Generic acknowledgement, optionally carrying byte counts. For a
`setup_wireless` request the same envelope reports progress and the outcome:

```json
{
  "type": "ack",
  "command": "setup_wireless",
  "ok": true,
  "wirelessState": "pending",
  "wirelessEndpoint": null,
  "message": "Switching ADB to Wi-Fi. Keep the USB cable connected...",
  "timestamp": 1765533601457
}
```

`wirelessState` is `pending`, `saved`, `ready`, or `error`. The final ack may
never arrive if the USB socket dies during `adb tcpip`; the app recovers the
state from the next `pc_status` after reconnecting.

### `pong` (bridge → app)

```json
{ "type": "pong", "timestamp": 1765533605001 }
```

The app measures RTT from the matching `ping` timestamp. Any inbound frame also
resets the 30-second liveness deadline, so a busy text stream does not need a
separate pong.

### `pc_status` (bridge → app)

Periodic health snapshot used by the Direct Mic screen.

```json
{
  "type": "pc_status",
  "timestamp": 1765533606000,
  "vbCableDevice": "CABLE Input (VB-Audio Virtual Cable)",
  "activeTarget": "CABLE Input",
  "receivedBytes": 64000,
  "wirelessReady": true,
  "wirelessEndpoint": "192.168.1.20:5555",
  "wirelessState": "ready",
  "wirelessMessage": "Wireless ADB connected at 192.168.1.20:5555."
}
```

`vbCableDevice` is `null` when VB-CABLE is not installed. `activeTarget` is the
current output device for Direct Mic. The `wireless*` fields are additive; old
clients ignore them. `wirelessReady` is `true` only when a wireless endpoint is
saved **and** the current ADB transport is usable.

## Binary audio frames

When `mode` is `mic`, the app sends binary WebSocket frames:

| Property | Value |
|----------|-------|
| Format | Signed 16-bit little-endian PCM |
| Channels | 1 (mono) |
| Sample rate | 16,000 Hz |
| Frame payload | Raw samples, no JSON header |

The bridge writes the samples to the selected Windows output device with
`sounddevice`. The app applies the gain slider to the PCM bytes before sending;
the bridge does not re-scale them.

## Error handling

- A malformed JSON frame is logged and ignored; it never terminates the
  connection.
- A text frame in `mic` mode is ignored.
- An audio frame in `typer` mode is ignored.
- The bridge does not echo typed text back to the app, so there is no feedback
  loop.
- The app treats a socket with no inbound frame for 30 seconds as dead.

## Versioning

The release version is carried by the APK/installer, not by the WebSocket
handshake. Version 1.2.0 keeps the 1.0 schema; only additive fields
(`setup_wireless`, `wireless*`) are allowed. If a breaking change is ever
required, add a new optional `v` field and keep the old behavior for at least
one minor release.
