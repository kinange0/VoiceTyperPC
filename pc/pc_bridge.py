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
import re
import shutil
import socket
import subprocess
import sys
import threading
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
ADB_TCP_PORT = 5555
SAMPLE_RATE = 16000
CHANNELS = 1
BLOCK_SAMPLES = 320  # 20 ms at 16 kHz

# The standalone bridge is a windowed (no-console) process. Without this flag,
# launching console tools such as adb.exe flashes a black cmd window every time.
SUBPROCESS_KWARGS = (
    {"creationflags": subprocess.CREATE_NO_WINDOW} if os.name == "nt" else {}
)


_adb_reported = False

# Wireless ADB state. The endpoint is persisted so a PC reboot can reconnect
# without plugging the phone in again. It is not a secret: just IP:port.
_wireless_endpoint: Optional[str] = None
_wireless_state = "idle"
_wireless_message: Optional[str] = None
_wireless_setup_running = False
_active_bridge_serial: Optional[str] = None
_wireless_attempt_at = 0.0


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
    """Pick one authorized transport, preferring the wireless bridge transport.

    After the one-tap USB setup, both USB and TCP transports can exist. The
    reverse tunnel must live on the TCP transport so unplugging the cable does
    not break the phone's localhost:8765 listener.
    """
    global _active_bridge_serial
    serials = list_adb_devices(adb)
    if not serials:
        return None
    if _active_bridge_serial and _active_bridge_serial in serials:
        return _active_bridge_serial
    for serial in serials:  # USB / plain TCP first; mDNS wireless-debugging names last
        if "_adb-tls-connect" not in serial:
            return serial
    return serials[0]


def select_usb_serial(adb: str) -> Optional[str]:
    """Return an authorized USB transport, ignoring TCP and emulator serials."""
    for serial in list_adb_devices(adb):
        if ":" in serial or serial.startswith("emulator-") or "_adb-tls" in serial:
            continue
        return serial
    return None


def is_wireless_serial(serial: Optional[str]) -> bool:
    return bool(serial and ":" in serial and "_adb-tls" not in serial)


def adb_command(adb: str, serial: Optional[str], *args: str) -> subprocess.CompletedProcess:
    cmd = [adb]
    if serial:
        cmd += ["-s", serial]
    cmd += list(args)
    return subprocess.run(
        cmd, capture_output=True, text=True, timeout=10, check=False, **SUBPROCESS_KWARGS
    )


_IPV4_RE = re.compile(r"\b(\d{1,3}(?:\.\d{1,3}){3})\b")
_ENDPOINT_RE = re.compile(r"^(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})$")


def _valid_ipv4(value: str) -> bool:
    parts = value.split(".")
    return len(parts) == 4 and all(part.isdigit() and 0 <= int(part) <= 255 for part in parts)


def _valid_endpoint(value: str) -> bool:
    match = _ENDPOINT_RE.match(value)
    if not match or not _valid_ipv4(match.group(1)):
        return False
    return 1 <= int(match.group(2)) <= 65535


def wireless_state_path() -> str:
    base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    return os.path.join(base, "VoiceTyperPC", "wireless.json")


def load_wireless_endpoint() -> Optional[str]:
    """Read the last known ADB-over-Wi-Fi endpoint. Never raises."""
    try:
        with open(wireless_state_path(), "r", encoding="utf-8") as handle:
            data = json.load(handle)
        endpoint = str(data.get("endpoint", "")).strip()
        return endpoint if _valid_endpoint(endpoint) else None
    except Exception:
        return None


def save_wireless_endpoint(endpoint: str) -> None:
    """Persist IP:port for the next bridge start. No credentials are stored."""
    try:
        path = wireless_state_path()
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as handle:
            json.dump(
                {"endpoint": endpoint, "updatedAt": int(time.time())},
                handle,
                ensure_ascii=True,
            )
    except Exception as exc:
        print(f"[ADB] Could not save wireless endpoint: {exc}")


def restore_wireless_state() -> None:
    global _wireless_endpoint, _wireless_state, _wireless_message
    endpoint = load_wireless_endpoint()
    if endpoint:
        _wireless_endpoint = endpoint
        _wireless_state = "saved"
        _wireless_message = "Saved Wi-Fi endpoint. Reconnecting..."


def get_device_wifi_ip(adb: str, serial: str) -> Optional[str]:
    """Resolve the phone's Wi-Fi IPv4 address over the current ADB transport."""
    probes = (
        ("shell", "ip", "-f", "inet", "addr", "show", "wlan0"),
        ("shell", "ip", "addr", "show", "wlan0"),
        ("shell", "ip", "-f", "inet", "addr", "show", "wlan1"),
        ("shell", "ifconfig", "wlan0"),
        ("shell", "ip", "route", "get", "8.8.8.8"),
    )
    for probe in probes:
        try:
            result = adb_command(adb, serial, *probe)
        except Exception:
            continue
        output = (result.stdout or "") + "\n" + (result.stderr or "")
        if result.returncode != 0 or not output.strip():
            continue
        if probe[-2:] == ("get", "8.8.8.8"):
            match = re.search(r"\bsrc\s+(\d{1,3}(?:\.\d{1,3}){3})\b", output)
            candidate = match.group(1) if match else ""
        else:
            match = re.search(
                r"\binet\s+(?:addr:)?(\d{1,3}(?:\.\d{1,3}){3})\b", output
            )
            candidate = match.group(1) if match else ""
        if candidate and _valid_ipv4(candidate) and not candidate.startswith("127."):
            return candidate
    return None


def adb_connect_endpoint(adb: str, endpoint: str) -> bool:
    """Connect the local adb server to a phone's TCP endpoint."""
    try:
        result = subprocess.run(
            [adb, "connect", endpoint],
            capture_output=True,
            text=True,
            timeout=12,
            check=False,
            **SUBPROCESS_KWARGS,
        )
    except Exception as exc:
        print(f"[ADB] connect {endpoint} failed: {exc}")
        return False
    output = ((result.stdout or "") + (result.stderr or "")).strip()
    lowered = output.lower()
    if result.returncode == 0 and "failed" not in lowered and (
        "connected to" in lowered or "already connected" in lowered
    ):
        print(f"[ADB] Wireless transport ready: {output}")
        return True
    print(f"[ADB] connect {endpoint}: {output or 'no response'}")
    return False


def wait_for_adb_serial(adb: str, serial: str, timeout: float = 8.0) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        if serial in list_adb_devices(adb):
            return True
        time.sleep(0.4)
    return False


def ensure_saved_wireless(adb: str, force: bool = False) -> bool:
    """Reconnect the saved wireless endpoint after a PC/phone Wi-Fi restart."""
    global _wireless_endpoint, _active_bridge_serial, _wireless_attempt_at, _wireless_state, _wireless_message
    endpoint = _wireless_endpoint
    if not endpoint:
        return False
    if endpoint in list_adb_devices(adb):
        _active_bridge_serial = endpoint
        _wireless_state = "ready"
        _wireless_message = f"Wireless ADB connected at {endpoint}."
        return True
    now = time.time()
    if not force and now - _wireless_attempt_at < 30:
        return False
    _wireless_attempt_at = now
    print(f"[ADB] Reconnecting saved wireless endpoint {endpoint}...")
    if adb_connect_endpoint(adb, endpoint) and wait_for_adb_serial(adb, endpoint):
        _active_bridge_serial = endpoint
        _wireless_state = "ready"
        _wireless_message = f"Wireless ADB connected at {endpoint}."
        save_wireless_endpoint(endpoint)
        return True
    _wireless_message = (
        "Saved Wi-Fi endpoint is not reachable yet. Plug in USB and run setup again, "
        "or check that the phone is on the same Wi-Fi network."
    )
    return False


def setup_wireless_adb(
    adb: Optional[str] = None,
    serial: Optional[str] = None,
    port: int = ADB_TCP_PORT,
) -> dict:
    """Switch an authorized USB phone to ADB over Wi-Fi.

    This is the same safe, no-root workflow used by scrcpy GUIs:
      1. read the phone's current wlan0 IP over USB;
      2. `adb tcpip 5555`;
      3. `adb connect IP:5555`;
      4. re-apply the reverse tunnel on the TCP transport.

    The phone's ADB key stays authorized, so no pairing code is needed.
    """
    global _wireless_endpoint, _wireless_state, _wireless_message, _active_bridge_serial
    adb = adb or resolve_adb()
    if not adb:
        return {"ok": False, "message": "adb.exe was not found. Re-run the PC installer."}

    target = serial or select_usb_serial(adb)
    if not target:
        current = select_adb_serial(adb)
        if is_wireless_serial(current):
            _wireless_endpoint = current
            _active_bridge_serial = current
            _wireless_state = "ready"
            _wireless_message = "Already connected over Wi-Fi."
            save_wireless_endpoint(current)
            setup_adb_reverse(PORT, current, adb)
            return {
                "ok": True,
                "already": True,
                "endpoint": current,
                "message": "Already connected over Wi-Fi.",
            }
        return {
            "ok": False,
            "message": "Connect the phone with a USB data cable and allow USB debugging first.",
        }

    ip = get_device_wifi_ip(adb, target)
    if not ip:
        return {
            "ok": False,
            "message": "Could not read the phone's Wi-Fi IP. Connect the phone to Wi-Fi, then retry.",
        }

    endpoint = f"{ip}:{port}"
    print(f"[ADB] Switching {target} to wireless ADB at {endpoint}...")
    try:
        result = adb_command(adb, target, "tcpip", str(port))
    except Exception as exc:
        return {"ok": False, "message": f"adb tcpip failed: {exc}"}
    output = ((result.stdout or "") + (result.stderr or "")).strip()
    if result.returncode != 0 or "error" in output.lower():
        return {"ok": False, "message": f"Could not enable ADB over Wi-Fi: {output or 'unknown error'}"}

    # adbd restarts when tcpip is enabled. Give it a moment, then retry the
    # connect a few times because some phones re-enumerate USB during restart.
    time.sleep(1.4)
    connected = False
    for _ in range(8):
        if adb_connect_endpoint(adb, endpoint):
            connected = True
            break
        time.sleep(0.8)
    if not connected:
        return {
            "ok": False,
            "message": f"Phone did not accept adb at {endpoint}. Keep USB connected and retry.",
        }
    if not wait_for_adb_serial(adb, endpoint, timeout=10.0):
        return {
            "ok": False,
            "message": "Wireless adb connected but the phone is not authorized yet. Unlock the phone and retry.",
        }

    _active_bridge_serial = endpoint
    _wireless_endpoint = endpoint
    tunnel_ok = setup_adb_reverse(PORT, endpoint, adb)
    if not tunnel_ok:
        time.sleep(0.8)
        tunnel_ok = setup_adb_reverse(PORT, endpoint, adb)

    save_wireless_endpoint(endpoint)
    _wireless_state = "ready"
    if tunnel_ok:
        _wireless_message = f"Wireless ready at {endpoint}. You can unplug USB."
        return {
            "ok": True,
            "endpoint": endpoint,
            "message": _wireless_message,
        }

    _wireless_message = f"Wi-Fi connected at {endpoint}, but the port 8765 tunnel is still starting."
    return {"ok": True, "endpoint": endpoint, "message": _wireless_message}


def run_wireless_gui() -> None:
    """PC-side one-click USB -> Wi-Fi setup window.

    This is the primary setup path: it detects an authorized USB transport on
    its own, enables the button only when the phone is ready, then runs the
    same scrcpy-style workflow as the in-app request.
    """
    try:
        import tkinter as tk
    except Exception as exc:  # pragma: no cover - only on stripped Python builds
        print(f"[Wireless] GUI unavailable: {exc}")
        return

    bg = "#111318"
    card = "#1b1f27"
    fg = "#f3f5f9"
    muted = "#9aa2b4"
    accent = "#f6b64b"
    good = "#42d392"
    bad = "#ff6b6b"
    line = "#2a3040"

    root = tk.Tk()
    root.title("VoiceTyperPC - Wireless setup")
    root.configure(bg=bg)
    root.resizable(False, False)
    icon_path = os.path.join(os.path.dirname(os.path.abspath(sys.executable)), "app_icon.ico")
    if not os.path.exists(icon_path):
        icon_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "app_icon.ico")
    try:
        if os.path.exists(icon_path):
            root.iconbitmap(default=icon_path)
    except Exception:
        pass

    outer = tk.Frame(root, bg=bg, padx=30, pady=24)
    outer.pack(fill="both", expand=True)

    tk.Label(
        outer, text="VOICETYPERPC", bg=bg, fg=accent,
        font=("Segoe UI", 9, "bold"), anchor="w",
    ).pack(fill="x")
    tk.Label(
        outer, text="Wireless setup", bg=bg, fg=fg,
        font=("Segoe UI", 21, "bold"), anchor="w",
    ).pack(fill="x", pady=(2, 0))
    tk.Label(
        outer,
        text="Connect the phone by USB once. This window detects it automatically.",
        bg=bg, fg=muted, font=("Segoe UI", 10), anchor="w",
    ).pack(fill="x", pady=(4, 16))

    status_card = tk.Frame(outer, bg=card, padx=18, pady=16, highlightthickness=1, highlightbackground=line)
    status_card.pack(fill="x")

    status_row = tk.Frame(status_card, bg=card)
    status_row.pack(fill="x")
    dot = tk.Canvas(status_row, width=18, height=18, bg=card, highlightthickness=0)
    dot.pack(side="left", padx=(0, 10), pady=(2, 0))
    dot_id = dot.create_oval(2, 2, 16, 16, fill=muted, outline="")

    status_title = tk.Label(
        status_row, text="Looking for a USB phone...", bg=card, fg=fg,
        font=("Segoe UI", 13, "bold"), anchor="w", justify="left",
    )
    status_title.pack(side="left", fill="x", expand=True)

    status_detail = tk.Label(
        status_card,
        text="Enable USB debugging on the phone, then connect a USB data cable.",
        bg=card, fg=muted, font=("Segoe UI", 9), anchor="w", justify="left",
        wraplength=540,
    )
    status_detail.pack(fill="x", pady=(8, 0))

    steps = tk.Frame(outer, bg=bg, pady=16)
    steps.pack(fill="x")
    for number, text in (
        ("1", "On the phone: Developer options -> USB debugging -> ON."),
        ("2", "Connect the USB data cable and tap Allow on the RSA prompt."),
        ("3", "Click Set up wireless. Keep the cable connected until it says ready."),
    ):
        row = tk.Frame(steps, bg=bg)
        row.pack(fill="x", pady=2)
        tk.Label(row, text=number, bg=bg, fg=accent, font=("Segoe UI", 9, "bold"), width=2, anchor="w").pack(side="left")
        tk.Label(row, text=text, bg=bg, fg=muted, font=("Segoe UI", 9), anchor="w").pack(side="left")

    action = tk.Button(
        outer, text="Waiting for USB phone...", bg="#343a47", fg="#8e96a8",
        activebackground="#343a47", activeforeground="#8e96a8",
        disabledforeground="#8e96a8", relief="flat", bd=0,
        font=("Segoe UI", 12, "bold"), padx=18, pady=12,
        cursor="arrow", state="disabled",
    )
    action.pack(fill="x", pady=(6, 10))

    footer = tk.Frame(outer, bg=bg)
    footer.pack(fill="x")
    endpoint_label = tk.Label(
        footer, text="", bg=bg, fg=muted, font=("Segoe UI", 8), anchor="w",
    )
    endpoint_label.pack(side="left", fill="x", expand=True)
    close_button = tk.Button(
        footer, text="Close", bg=bg, fg=muted, activebackground=bg,
        activeforeground=fg, relief="flat", bd=0, font=("Segoe UI", 9),
        cursor="hand2", command=lambda: on_close(),
    )
    close_button.pack(side="right")

    saved = load_wireless_endpoint()
    if saved:
        endpoint_label.config(text=f"Saved endpoint: {saved}")

    state = {"mode": "detect", "adb": resolve_adb(), "running": True}
    messages: "queue.Queue[dict]" = queue.Queue()

    def set_status(kind: str, title: str, detail: str) -> None:
        colors = {"detect": muted, "busy": accent, "good": good, "bad": bad}
        dot.itemconfigure(dot_id, fill=colors.get(kind, muted))
        status_title.config(text=title)
        status_detail.config(text=detail)

    def set_button(text: str, enabled: bool, command=None) -> None:
        if enabled:
            action.config(
                text=text, state="normal", command=command, bg=accent,
                fg="#17181c", activebackground="#ffca6e", activeforeground="#17181c",
                cursor="hand2",
            )
            action.bind("<Enter>", lambda _e: action.config(bg="#ffca6e"))
            action.bind("<Leave>", lambda _e: action.config(bg=accent))
        else:
            action.unbind("<Enter>")
            action.unbind("<Leave>")
            action.config(
                text=text, state="disabled", bg="#343a47", fg="#8e96a8",
                activebackground="#343a47", activeforeground="#8e96a8",
                cursor="arrow",
            )

    def apply_setup(result: dict) -> None:
        if result.get("ok"):
            state["mode"] = "success"
            endpoint = result.get("endpoint") or load_wireless_endpoint() or ""
            title = "Wireless ready" + (f" at {endpoint}" if endpoint else "")
            set_status("good", title, "You can unplug the USB cable now. The phone reconnects automatically.")
            set_button("Done", True, on_close)
            if endpoint:
                endpoint_label.config(text=f"Saved endpoint: {endpoint}")
        else:
            state["mode"] = "error"
            message = str(result.get("message") or "Wireless setup failed. Keep USB connected and try again.")
            set_status("bad", "Wireless setup failed", message)
            set_button("Check USB and try again", True, retry)

    def start_setup() -> None:
        if state["mode"] == "busy":
            return
        state["mode"] = "busy"
        set_status(
            "busy",
            "Switching ADB to Wi-Fi...",
            "Keep the USB cable connected. The phone's ADB daemon restarts; this takes 10-20 seconds.",
        )
        set_button("Setting up wireless...", False)

        def worker() -> None:
            try:
                result = setup_wireless_adb(adb=state["adb"])
            except Exception as exc:
                result = {"ok": False, "message": f"Wireless setup crashed: {exc}"}
            messages.put({"setup": result})

        threading.Thread(target=worker, daemon=True).start()

    def retry() -> None:
        state["mode"] = "detect"
        set_status("detect", "Looking for a USB phone...", "Connect the cable, unlock the phone, and tap Allow on the RSA prompt.")
        set_button("Waiting for USB phone...", False)

    def apply_detection(info: dict) -> None:
        if state["mode"] != "detect":
            return
        if info.get("error"):
            set_status("bad", "Could not read the ADB device list", str(info["error"]))
            set_button("Check USB and try again", True, retry)
            return
        state["adb"] = info.get("adb")
        if not state["adb"]:
            set_status(
                "bad",
                "adb.exe was not found",
                "Re-run the VoiceTyperPC Setup exe to restore the bundled platform-tools.",
            )
            set_button("Waiting for adb...", False)
            return
        usb = info.get("usb")
        wireless = info.get("wireless")
        if usb:
            set_status(
                "detect",
                "USB phone detected",
                f"{usb} is authorized. Click Set up wireless, then unplug the cable when it is ready.",
            )
            set_button("Set up wireless", True, start_setup)
        elif wireless:
            set_status(
                "good",
                "Already connected over Wi-Fi",
                f"{wireless} is active. No USB cable is needed.",
            )
            set_button("Wireless already active", False)
            endpoint_label.config(text=f"Saved endpoint: {wireless}")
        else:
            set_status(
                "detect",
                "Waiting for a USB phone",
                "Enable USB debugging, connect a data cable, and tap Allow on the phone. Detection is automatic.",
            )
            set_button("Waiting for USB phone...", False)

    def detect_loop() -> None:
        while state["running"]:
            try:
                adb = resolve_adb()
                usb = select_usb_serial(adb) if adb else None
                current = select_adb_serial(adb) if adb else None
                wireless = current if is_wireless_serial(current) else None
                messages.put({"adb": adb, "usb": usb, "wireless": wireless})
            except Exception as exc:
                messages.put({"error": str(exc)})
            for _ in range(20):
                if not state["running"]:
                    return
                time.sleep(0.1)

    def pump() -> None:
        try:
            while True:
                info = messages.get_nowait()
                if "setup" in info:
                    apply_setup(info["setup"])
                else:
                    apply_detection(info)
        except queue.Empty:
            pass
        if state["running"]:
            root.after(200, pump)

    def on_close() -> None:
        state["running"] = False
        try:
            root.destroy()
        except Exception:
            pass

    root.protocol("WM_DELETE_WINDOW", on_close)
    root.update_idletasks()
    width = max(640, root.winfo_reqwidth())
    height = max(520, root.winfo_reqheight())
    x = (root.winfo_screenwidth() - width) // 2
    y = (root.winfo_screenheight() - height) // 3
    root.geometry(f"{width}x{height}+{x}+{y}")

    threading.Thread(target=detect_loop, daemon=True).start()
    root.after(200, pump)
    root.mainloop()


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
    global _tunnel_up, _active_bridge_serial, _wireless_endpoint, _wireless_state, _wireless_message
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
            if is_wireless_serial(target):
                # adb remembers the last `connect` target across bridge restarts.
                # Reflect that as "ready" instead of the restored "saved" state.
                _active_bridge_serial = target
                _wireless_endpoint = target
                _wireless_state = "ready"
                _wireless_message = f"Wireless ADB connected at {target}."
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
    """Reconnect a paired phone and re-apply the reverse tunnel.

    The first choice is the saved Wi-Fi endpoint from the one-tap USB setup.
    If that is unavailable, fall back to mDNS Wireless Debugging. USB remains
    a valid transport at all times.
    """
    adb = resolve_adb()
    if adb and not (serial or select_adb_serial(adb)):
        ensure_saved_wireless(adb)
        if not select_adb_serial(adb):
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
        "wirelessReady": _wireless_state == "ready" and bool(_wireless_endpoint),
        "wirelessEndpoint": _wireless_endpoint,
        "wirelessState": _wireless_state,
        "wirelessMessage": _wireless_message,
        "timestamp": int(time.time() * 1000),
    }


async def send_json_safe(websocket, payload: dict) -> bool:
    try:
        await websocket.send(json.dumps(payload))
        return True
    except Exception:
        # adbd restarts as soon as tcpip is enabled; losing the USB socket is
        # expected. The phone will reconnect through the new TCP transport.
        return False


async def run_wireless_setup(websocket) -> None:
    """Run the blocking adb switch off the event loop, then report the result."""
    global _wireless_setup_running, _wireless_state, _wireless_message
    if _wireless_setup_running:
        await send_json_safe(
            websocket,
            {
                "type": "ack",
                "command": "setup_wireless",
                "ok": False,
                "wirelessState": _wireless_state,
                "message": "Wireless setup is already running.",
                "timestamp": int(time.time() * 1000),
            },
        )
        return

    _wireless_setup_running = True
    _wireless_state = "pending"
    _wireless_message = "Switching ADB to Wi-Fi. Keep the USB cable connected..."
    await send_json_safe(
        websocket,
        {
            "type": "ack",
            "command": "setup_wireless",
            "ok": True,
            "wirelessState": "pending",
            "wirelessEndpoint": _wireless_endpoint,
            "message": _wireless_message,
            "timestamp": int(time.time() * 1000),
        },
    )
    # Let the pending ack leave the socket before adb restarts adbd.
    await asyncio.sleep(0.2)

    try:
        result = await asyncio.to_thread(setup_wireless_adb)
    except Exception as exc:
        result = {"ok": False, "message": f"Wireless setup crashed: {exc}"}

    if result.get("ok"):
        _wireless_state = "ready"
        _wireless_message = str(result.get("message") or "Wireless ready.")
    else:
        _wireless_state = "error"
        _wireless_message = str(result.get("message") or "Wireless setup failed.")

    print(f"[ADB] Wireless setup: {_wireless_message}")
    await send_json_safe(
        websocket,
        {
            "type": "ack",
            "command": "setup_wireless",
            "ok": bool(result.get("ok")),
            "wirelessState": _wireless_state,
            "wirelessEndpoint": _wireless_endpoint,
            "message": _wireless_message,
            "timestamp": int(time.time() * 1000),
        },
    )
    _wireless_setup_running = False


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
            elif msg_type == "setup_wireless":
                asyncio.create_task(run_wireless_setup(websocket))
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
    parser.add_argument(
        "--setup-wireless",
        action="store_true",
        help="Open the PC-side USB-to-Wi-Fi setup window and exit when closed",
    )
    args = parser.parse_args()

    if args.setup_wireless:
        run_wireless_gui()
        return

    if port_in_use(args.port):
        print(f"[Bridge] Port {args.port} already in use - another instance is running. Exiting.")
        return

    restore_wireless_state()
    if _wireless_endpoint:
        print(f"[ADB] Saved wireless endpoint: {_wireless_endpoint}")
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

