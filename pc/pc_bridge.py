#!/usr/bin/env python3
"""
VoiceTyperPC — Ultra-Lightweight Windows PC Companion Bridge
Receives Swahili/English text, voice commands, and 16kHz 16-bit mono PCM audio
over WebSocket port 8765 via ADB Wireless Debugging (adb reverse tcp:8765 tcp:8765).

Coexists safely with scrcpy (ports 27183+). Target footprint: <20MB RAM, near-zero idle CPU.
"""

from __future__ import annotations

import argparse
import asyncio
import importlib.util
import json
import os
import queue
import shutil
import socket
import subprocess
import sys
import time
from typing import List, Optional

# --- Silent background support -------------------------------------------------
# pythonw.exe (used by the one-time background setup) has no console, so Python
# leaves sys.stdout/sys.stderr as None. Route diagnostics to a small log file so
# every existing print() keeps working and failures remain inspectable.
if sys.stdout is None or sys.stderr is None:
    try:
        _log_dir = os.path.join(
            os.environ.get("LOCALAPPDATA", os.path.expanduser("~")), "VoiceTyperPC"
        )
        os.makedirs(_log_dir, exist_ok=True)
        _log_file = open(
            os.path.join(_log_dir, "bridge.log"), "a", encoding="utf-8", buffering=1
        )
        sys.stdout = _log_file
        sys.stderr = _log_file
    except Exception:
        pass

try:
    import websockets
    from websockets.exceptions import ConnectionClosed
except ImportError:
    print("[Error] Missing 'websockets'. Run: pip install websockets pyautogui pyperclip sounddevice numpy")
    sys.exit(1)

TYPING_AVAILABLE: Optional[bool] = None
pyautogui = None
pyperclip = None


def load_typing() -> bool:
    """Import pyautogui/pyperclip on first keystroke to keep idle RAM low."""
    global TYPING_AVAILABLE, pyautogui, pyperclip
    if TYPING_AVAILABLE is not None:
        return TYPING_AVAILABLE
    try:
        import pyautogui as _pg
        import pyperclip as _pc

        _pg.FAILSAFE = False
        _pg.PAUSE = 0
        _pg.MINIMUM_DURATION = 0
        _pg.MINIMUM_SLEEP = 0
        pyautogui, pyperclip = _pg, _pc
        TYPING_AVAILABLE = True
    except ImportError:
        TYPING_AVAILABLE = False
    return TYPING_AVAILABLE


PORT = 8765
SAMPLE_RATE = 16000
CHANNELS = 1
BLOCK_SAMPLES = 320  # 20 ms at 16 kHz

# The standalone bridge is a windowed (no-console) process. Without this flag,
# launching console tools such as adb.exe flashes a black cmd window every time.
SUBPROCESS_KWARGS = (
    {"creationflags": subprocess.CREATE_NO_WINDOW} if os.name == "nt" else {}
)


_adb_reported = False


def resolve_adb() -> Optional[str]:
    """Find adb.exe: bundled platform-tools first, then PATH/scrcpy/SDK copies."""
    global _adb_reported
    base = os.path.dirname(
        sys.executable if getattr(sys, "frozen", False) else os.path.abspath(__file__)
    )
    candidates = [
        os.path.join(base, "platform-tools", "adb.exe"),
        shutil.which("adb") or "",
        r"C:\scrcpy\adb.exe",
        os.path.join(os.environ.get("LOCALAPPDATA", ""), "Android", "Sdk", "platform-tools", "adb.exe"),
        os.path.join(os.environ.get("USERPROFILE", ""), "platform-tools", "adb.exe"),
    ]
    for candidate in candidates:
        if candidate and os.path.isfile(candidate):
            if not _adb_reported:
                print(f"[ADB] Using adb: {candidate}")
                _adb_reported = True
            return candidate
    return None


def list_adb_devices(adb: str) -> List[str]:
    """Return serials of authorized devices only (never ports owned by scrcpy)."""
    try:
        result = subprocess.run(
            [adb, "devices"],
            capture_output=True,
            text=True,
            timeout=6,
            check=False,
            **SUBPROCESS_KWARGS,
        )
    except Exception:
        return []
    serials: List[str] = []
    for line in (result.stdout or "").splitlines()[1:]:
        parts = line.split()
        if len(parts) >= 2 and parts[1] == "device":
            serials.append(parts[0])
    return serials


def select_adb_serial(adb: str) -> Optional[str]:
    """Pick one authorized Pixel transport when several are attached to the same phone."""
    serials = list_adb_devices(adb)
    if not serials:
        return None
    for serial in serials:  # USB / plain TCP first; mDNS wireless-debugging names last
        if "_adb-tls-connect" not in serial:
            return serial
    return serials[0]


def adb_command(adb: str, serial: Optional[str], *args: str) -> subprocess.CompletedProcess:
    cmd = [adb]
    if serial:
        cmd += ["-s", serial]
    cmd += list(args)
    return subprocess.run(
        cmd, capture_output=True, text=True, timeout=10, check=False, **SUBPROCESS_KWARGS
    )


def port_in_use(port: int) -> bool:
    """True when something already listens on the bridge port (single-instance guard)."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.settimeout(0.4)
        return probe.connect_ex(("127.0.0.1", port)) == 0


_tunnel_up: Optional[bool] = None
_mdns_attempts: dict = {}


def adb_auto_connect(adb: str) -> bool:
    """Connect to paired phones advertising Wireless Debugging over mDNS.

    Android rotates the wireless-debugging port, so mDNS discovery is the only
    reliable way to reattach automatically when the phone leaves/returns to the
    same Wi-Fi network. Pairing is still a one-time phone-side step.
    """
    try:
        result = subprocess.run(
            [adb, "mdns", "services"],
            capture_output=True,
            text=True,
            timeout=8,
            check=False,
            **SUBPROCESS_KWARGS,
        )
    except Exception:
        return False

    endpoints = []
    for line in (result.stdout or "").splitlines():
        parts = line.split()
        if len(parts) < 3:
            continue
        endpoint = parts[-1]
        if "_adb-tls-connect._tcp" in line:
            endpoints.insert(0, endpoint)  # TLS wireless debugging first
        elif "_adb._tcp" in line:
            endpoints.append(endpoint)  # legacy adb tcpip (port 5555)

    now = time.time()
    for endpoint in endpoints:
        if ":" not in endpoint:
            continue
        if now - _mdns_attempts.get(endpoint, 0.0) < 30:
            continue  # do not hammer the same endpoint every watchdog tick
        _mdns_attempts[endpoint] = now
        print(f"[ADB] Wireless debugging found at {endpoint}; connecting...")
        try:
            res = subprocess.run(
                [adb, "connect", endpoint],
                capture_output=True,
                text=True,
                timeout=12,
                check=False,
                **SUBPROCESS_KWARGS,
            )
        except Exception as exc:
            print(f"[ADB] Auto-connect failed: {exc}")
            continue
        out = ((res.stdout or "") + (res.stderr or "")).strip()
        if res.returncode == 0 and "failed" not in out.lower():
            print(f"[ADB] {out}")
            time.sleep(0.4)
            return True
    return False


def setup_adb_reverse(
    port: int = PORT,
    serial: Optional[str] = None,
    adb: Optional[str] = None,
) -> bool:
    """Configure ADB reverse tunnel without disturbing scrcpy ports (27183+)."""
    global _tunnel_up
    adb = adb or resolve_adb()
    if not adb:
        if _tunnel_up is not False:
            print("[ADB] 'adb' not found on PATH. Run manually: adb reverse tcp:8765 tcp:8765")
        _tunnel_up = False
        return False

    target = serial or select_adb_serial(adb)
    if not target:
        if _tunnel_up is not False:
            print("[ADB] Waiting for device (no authorized ADB device detected yet)")
        _tunnel_up = False
        return False

    try:
        result = adb_command(adb, target, "reverse", f"tcp:{port}", f"tcp:{port}")
        if result.returncode == 0:
            if _tunnel_up is not True:
                print(f"[ADB] Tunnel active: phone localhost:{port} -> PC 127.0.0.1:{port} ({target})")
            _tunnel_up = True
            return True
        stderr = (result.stderr or "").strip()
        if _tunnel_up is not False:
            print(f"[ADB] Waiting for device ({stderr or 'device not ready'})")
        _tunnel_up = False
        return False
    except FileNotFoundError:
        if _tunnel_up is not False:
            print("[ADB] 'adb' not found on PATH. Run manually: adb reverse tcp:8765 tcp:8765")
        _tunnel_up = False
        return False
    except Exception as exc:
        if _tunnel_up is not False:
            print(f"[ADB] Setup warning: {exc}")
        _tunnel_up = False
        return False


def ensure_adb_tunnel(port: int = PORT, serial: Optional[str] = None) -> bool:
    """Reconnect a paired phone over mDNS, then re-apply the reverse tunnel.

    This is the piece that makes the bridge recover after the phone leaves and
    returns to the same Wi-Fi network. Android rotates the wireless-debugging
    port, so a plain `adb connect` to the previous port is not enough.
    """
    adb = resolve_adb()
    if adb and not (serial or select_adb_serial(adb)):
        adb_auto_connect(adb)
    return setup_adb_reverse(port, serial, adb)


VB_CABLE_PROBE = r"""
import json, sys
try:
    import sounddevice as sd

    devices = sd.query_devices()
except Exception:
    print(json.dumps({"name": None, "index": None}))
    raise SystemExit(0)
needle = (sys.argv[1] if len(sys.argv) > 1 else "CABLE Input").lower()
for idx, dev in enumerate(devices):
    if dev.get("max_output_channels", 0) >= 1 and needle in dev.get("name", "").lower():
        print(json.dumps({"name": dev.get("name"), "index": idx}))
        break
else:
    print(json.dumps({"name": None, "index": None}))
"""


def _find_vbcable_inprocess(preferred_name: Optional[str]) -> tuple:
    """Query PortAudio directly. Used by the frozen build, where sys.executable
    is the bridge itself and cannot run the VB_CABLE_PROBE snippet."""
    try:
        import sounddevice as sd

        devices = sd.query_devices()
    except Exception as exc:
        print(f"[Audio] Device probe failed: {exc}")
        return None, None
    needle = (preferred_name or "CABLE Input").lower()
    for index, dev in enumerate(devices):
        if dev.get("max_output_channels", 0) >= 1 and needle in dev.get("name", "").lower():
            return dev.get("name"), index
    return None, None


def find_vbcable_device(preferred_name: Optional[str] = None) -> tuple:
    """Locate VB-CABLE. Frozen builds probe in-process; dev builds use a
    short-lived subprocess to keep idle RAM tiny."""
    if getattr(sys, "frozen", False):
        return _find_vbcable_inprocess(preferred_name)
    try:
        result = subprocess.run(
            [sys.executable, "-c", VB_CABLE_PROBE, preferred_name or "CABLE Input"],
            capture_output=True,
            text=True,
            timeout=25,
            check=False,
            **SUBPROCESS_KWARGS,
        )
        lines = (result.stdout or "").strip().splitlines()
        if not lines:
            return None, None
        payload = json.loads(lines[-1])
        return payload.get("name"), payload.get("index")
    except Exception:
        return None, None


class VirtualMicRouter:
    """Routes incoming 16kHz Int16 PCM packets to VB-CABLE with minimal RAM."""

    def __init__(self, device_name: Optional[str], device_index: Optional[int]) -> None:
        self.device_name = device_name
        self.device_index = device_index
        self.pcm_queue: queue.Queue[bytes] = queue.Queue(maxsize=48)
        self.stream = None
        self._open_attempted = False

        if device_name:
            print(f"[Audio] VB-CABLE detected -> {device_name} (stream opens on first audio frame)")
        else:
            print("[Audio] VB-CABLE not detected; Direct Mic audio packets will be ignored.")

    def _open_stream(self) -> None:
        """Import sounddevice and open the CABLE Input only when audio actually arrives."""
        self._open_attempted = True
        if not self.device_name:
            return
        try:
            import sounddevice as sd
        except ImportError:
            print("[Audio] sounddevice missing; Direct Mic audio disabled.")
            return
        try:
            needle = self.device_name.lower()
            device = None
            for idx, dev in enumerate(sd.query_devices()):
                if needle in dev.get("name", "").lower() and dev.get("max_output_channels", 0) >= 1:
                    device = idx
                    self.device_name = dev.get("name")
                    break
            if device is None:
                print("[Audio] VB-CABLE input not found; audio ignored.")
                return
            self.stream = sd.RawOutputStream(
                samplerate=SAMPLE_RATE,
                blocksize=BLOCK_SAMPLES,
                device=device,
                channels=CHANNELS,
                dtype="int16",
                callback=self._audio_callback,
            )
            self.stream.start()
            print(f"[Audio] Virtual mic active -> {self.device_name}")
        except Exception as exc:
            print(f"[Audio] Could not open VB-CABLE output: {exc}")
            self.stream = None

    def _audio_callback(self, outdata: bytearray, frames: int, _time_info, _status) -> None:
        needed = frames * 2  # 16-bit mono = 2 bytes per frame
        chunk = bytearray()
        while len(chunk) < needed:
            try:
                part = self.pcm_queue.get_nowait()
                chunk.extend(part)
            except queue.Empty:
                break
        if len(chunk) < needed:
            chunk.extend(b"\x00" * (needed - len(chunk)))
        outdata[:] = chunk[:needed]

    def push_pcm(self, payload: bytes) -> None:
        if not payload:
            return
        if self.stream is None:
            if self._open_attempted:
                return
            self._open_stream()
            if self.stream is None:
                return
        # Slice into 20ms frames to avoid jitter and keep latency tight
        frame_bytes = BLOCK_SAMPLES * 2
        for offset in range(0, len(payload), frame_bytes):
            segment = payload[offset : offset + frame_bytes]
            if self.pcm_queue.full():
                try:
                    self.pcm_queue.get_nowait()
                except queue.Empty:
                    pass
            try:
                self.pcm_queue.put_nowait(segment)
            except queue.Full:
                pass

    def close(self) -> None:
        if self.stream is not None:
            try:
                self.stream.stop()
                self.stream.close()
            except Exception:
                pass


def inject_unicode_text(text: str) -> None:
    """Type Swahili/English Unicode text at the active Windows cursor via clipboard paste."""
    if not text or not load_typing():
        return
    clean = text.strip()
    if not clean:
        return
    output = f"{clean} "
    try:
        # Fast path: pure ASCII can be typed directly without clipboard round-trip.
        if all(ord(c) < 128 for c in output):
            pyautogui.write(output)
            return
        # Unicode path: clipboard + Ctrl+V (pyautogui.write does not support non-ASCII).
        pyperclip.copy(output)
        pyautogui.keyDown("ctrl")
        pyautogui.keyDown("v")
        pyautogui.keyUp("v")
        pyautogui.keyUp("ctrl")
    except Exception as exc:
        print(f"[Typer] Injection error: {exc}")


def execute_voice_command(command: str) -> None:
    """Map VoiceTyperPC commands to Windows keyboard shortcuts."""
    if not command or not load_typing():
        return
    try:
        if command == "backspace_word":
            pyautogui.keyDown("ctrl")
            pyautogui.keyDown("backspace")
            pyautogui.keyUp("backspace")
            pyautogui.keyUp("ctrl")
        elif command == "clear_all":
            pyautogui.keyDown("ctrl")
            pyautogui.keyDown("a")
            pyautogui.keyUp("a")
            pyautogui.keyUp("ctrl")
            pyautogui.press("backspace")
        elif command in ("new_line", "submit_enter"):
            pyautogui.press("enter")
        elif command == "punctuation_period":
            pyperclip.copy(".")
            pyautogui.keyDown("ctrl")
            pyautogui.keyDown("v")
            pyautogui.keyUp("v")
            pyautogui.keyUp("ctrl")
        elif command == "punctuation_comma":
            pyperclip.copy(",")
            pyautogui.keyDown("ctrl")
            pyautogui.keyDown("v")
            pyautogui.keyUp("v")
            pyautogui.keyUp("ctrl")
        elif command == "punctuation_question":
            pyperclip.copy("?")
            pyautogui.keyDown("ctrl")
            pyautogui.keyDown("v")
            pyautogui.keyUp("v")
            pyautogui.keyUp("ctrl")
    except Exception as exc:
        print(f"[Command] Execution error ({command}): {exc}")


async def adb_watchdog(port: int, serial: Optional[str]) -> None:
    """Reconnect a phone that left Wi-Fi, then re-apply the reverse tunnel."""
    while True:
        await asyncio.sleep(20)
        # adb/mDNS probes are synchronous and may block for several seconds.
        # Keep them off the asyncio event loop so active WebSockets stay alive.
        await asyncio.to_thread(ensure_adb_tunnel, port, serial)


def pc_status_payload(mic_router: "VirtualMicRouter") -> dict:
    return {
        "type": "pc_status",
        "vbCableDevice": mic_router.device_name,
        "activeTarget": "Windows Active Cursor",
        "timestamp": int(time.time() * 1000),
    }


async def handle_client(websocket, mic_router: VirtualMicRouter) -> None:
    peer = getattr(websocket, "remote_address", ("unknown", 0))
    print(f"[WS] Pixel 7a connected from {peer}")

    await websocket.send(json.dumps(pc_status_payload(mic_router)))

    try:
        async for message in websocket:
            if isinstance(message, bytes):
                mic_router.push_pcm(message)
                continue

            try:
                data = json.loads(message)
            except json.JSONDecodeError:
                continue

            msg_type = data.get("type")
            if msg_type == "ping":
                await websocket.send(
                    json.dumps({"type": "pong", "timestamp": int(time.time() * 1000)})
                )
            elif msg_type == "text":
                text = data.get("text", "")
                if text:
                    inject_unicode_text(text)
                    await websocket.send(
                        json.dumps({"type": "ack", "timestamp": int(time.time() * 1000)})
                    )
            elif msg_type == "command":
                cmd = data.get("command", "")
                if cmd:
                    execute_voice_command(cmd)
                    await websocket.send(
                        json.dumps({"type": "ack", "timestamp": int(time.time() * 1000)})
                    )
            elif msg_type == "hello":
                device = data.get("device", "mobile")
                mode = data.get("mode", "typer")
                print(f"[WS] Handshake: device={device}, mode={mode}")
                await websocket.send(json.dumps(pc_status_payload(mic_router)))
    except ConnectionClosed:
        pass
    finally:
        print("[WS] Phone disconnected")


async def main() -> None:
    parser = argparse.ArgumentParser(description="VoiceTyperPC Windows Companion Bridge")
    parser.add_argument("--port", type=int, default=PORT, help="WebSocket port (default: 8765)")
    parser.add_argument("--audio-device", type=str, default=None, help="Substring of VB-CABLE device name")
    parser.add_argument("--serial", type=str, default=None, help="ADB device serial (auto-detected when omitted)")
    args = parser.parse_args()

    if port_in_use(args.port):
        print(f"[Bridge] Port {args.port} already in use - another instance is running. Exiting.")
        return

    ensure_adb_tunnel(args.port, args.serial)
    cable_name, cable_index = find_vbcable_device(args.audio_device)
    mic_router = VirtualMicRouter(cable_name, cable_index)

    if importlib.util.find_spec("pyautogui") is None or importlib.util.find_spec("pyperclip") is None:
        print("[Warn] pyautogui/pyperclip missing. Keyboard injection disabled.")

    watchdog_task = asyncio.create_task(adb_watchdog(args.port, args.serial))
    print(f"[Bridge] Listening on ws://127.0.0.1:{args.port} (Ctrl+C to quit)")

    try:
        async with websockets.serve(
            lambda ws: handle_client(ws, mic_router),
            "127.0.0.1",
            args.port,
            ping_interval=15,
            ping_timeout=15,
            max_size=2**20,
        ):
            await asyncio.Future()
    finally:
        watchdog_task.cancel()
        mic_router.close()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\n[Bridge] Stopped.")
