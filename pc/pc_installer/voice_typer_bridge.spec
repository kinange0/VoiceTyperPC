# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller build for the silent VoiceTyperPC bridge (no console)."""
import os

from PyInstaller.utils.hooks import collect_data_files, collect_dynamic_libs

PROJECT = os.path.abspath(os.path.join(SPECPATH, ".."))
SCRIPT = os.path.join(PROJECT, "pc_bridge.py")
ICON = os.path.join(PROJECT, "app_icon.ico")

# sounddevice (Direct Mic / VB-CABLE detection) needs its bundled PortAudio
# DLLs; the 32-bit / ARM64 variants are filtered out to keep the installer small.
_audio_datas = collect_data_files("_sounddevice_data")
_audio_datas = [
    (src, dest)
    for src, dest in _audio_datas
    if "dylib" not in src.lower()
    and "32bit" not in src.lower()
    and "arm64" not in src.lower()
    and "__pycache__" not in src.lower()
    and ".github" not in src.lower()
]
_audio_bins = [
    (src, dest)
    for src, dest in collect_dynamic_libs("_sounddevice_data")
    if "32bit" not in src.lower() and "arm64" not in src.lower()
]

a = Analysis(
    [SCRIPT],
    pathex=[PROJECT],
    binaries=_audio_bins,
    datas=_audio_datas,
    hiddenimports=[
        "websockets",
        "pyautogui",
        "pyperclip",
        "pyscreeze",
        "pymsgbox",
        "pytweening",
        "pygetwindow",
        "pyrect",
        "mouseinfo",
        "sounddevice",
        "tkinter",
        "tkinter.ttk",
        "tkinter.font",
    ],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[
        # sounddevice only imports numpy lazily for its high-level helpers;
        # the bridge works with raw bytes, so numpy is not needed.
        "numpy",
        "matplotlib",
        "pytest",
    ],
    noarchive=False,
    optimize=2,
)

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="VoiceTyperPCBridge",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=ICON,
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name="VoiceTyperPCBridge",
)
