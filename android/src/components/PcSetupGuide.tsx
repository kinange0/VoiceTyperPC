import { useState } from 'react';
import {
  CheckCircle2,
  Gauge,
  Loader2,
  Monitor,
  Usb,
  Wifi,
} from 'lucide-react';
import type { ConnectionStatus, PcCompanionStatus } from '../store/voiceSlice';

interface PcSetupGuideProps {
  wsUrl: string;
  onWsUrlChange: (url: string) => void;
  onReconnect: () => void;
  connectionStatus: ConnectionStatus;
  pcStatus: PcCompanionStatus;
  onSetupWireless: () => void;
  isNative: boolean;
}

export function PcSetupGuide({
  wsUrl,
  onWsUrlChange,
  onReconnect,
  connectionStatus,
  pcStatus,
  onSetupWireless,
  isNative,
}: PcSetupGuideProps) {
  const [urlInput, setUrlInput] = useState(wsUrl);
  const [liteMode, setLiteMode] = useState(
    () => document.documentElement.dataset.perf === 'lite'
  );
  const isConnected = connectionStatus === 'connected';
  const wirelessPending = pcStatus.wirelessState === 'pending';
  const wirelessReady = pcStatus.wirelessState === 'ready';

  const handleSaveUrl = () => {
    onWsUrlChange(urlInput.trim() || 'ws://localhost:8765');
    onReconnect();
  };

  // Rendering preference only. Nothing about the bridge, audio, or stored
  // transcripts changes when this is toggled.
  const handleLiteToggle = () => {
    const next = !liteMode;
    setLiteMode(next);
    document.documentElement.dataset.perf = next ? 'lite' : 'full';
    try {
      localStorage.setItem('vt:perf', next ? 'lite' : 'full');
    } catch {
      // Private mode / storage disabled; the in-memory setting still applies.
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-6">
      <section
        aria-label="Windows PC and phone pairing"
        className="vt-card flex flex-col gap-5 p-4 sm:p-5 lg:col-span-7"
      >
        <div>
          <h2 className="font-display text-[15px] font-semibold text-fg">
            1. Install the Windows bridge (one time)
          </h2>
          <p className="mt-1 text-[11px] leading-snug text-fg-3">
            Run <span className="font-mono text-fg-2">VoiceTyperPC-Setup.exe</span> on
            the PC. It installs the bridge, the bundled adb tool and the Start-menu
            pairing helper. No Python, no pip and no Android SDK are needed.
          </p>
        </div>

        <ol className="space-y-2.5 text-[11.5px] leading-relaxed text-fg-3">
          <li className="flex gap-2.5">
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-line text-[10px] font-semibold text-fg-2">
              1
            </span>
            <span>
              Double-click the Setup file. If SmartScreen appears, choose{' '}
              <span className="font-medium text-fg-2">More info</span> →{' '}
              <span className="font-medium text-fg-2">Run anyway</span>.
            </span>
          </li>
          <li className="flex gap-2.5">
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-line text-[10px] font-semibold text-fg-2">
              2
            </span>
            <span>
              Keep <span className="font-medium text-fg-2">Start the bridge with Windows</span>{' '}
              checked. The bridge listens only on{' '}
              <span className="font-mono text-fg-2">127.0.0.1:8765</span>.
            </span>
          </li>
          <li className="flex gap-2.5">
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-line text-[10px] font-semibold text-fg-2">
              3
            </span>
            <span>
              Status and errors: Start menu →{' '}
              <span className="font-medium text-fg-2">VoiceTyperPC → Diagnostics</span>.
              The log is at{' '}
              <span className="font-mono text-fg-2">
                %LOCALAPPDATA%\VoiceTyperPC\bridge.log
              </span>
              .
            </span>
          </li>
        </ol>

        <div className="border-t border-line pt-4">
          <div className="flex items-center gap-2">
            <Usb className="h-4 w-4 text-accent" aria-hidden="true" />
            <h3 className="text-[12.5px] font-semibold text-fg">
              2. Connect once with USB
            </h3>
          </div>
          <ol className="mt-2.5 space-y-2 text-[11.5px] leading-relaxed text-fg-3">
            <li>
              1. Phone: Settings → System → Developer options →{' '}
              <span className="font-medium text-fg-2">USB debugging</span> → ON.
            </li>
            <li>
              2. Plug in a USB <span className="font-medium text-fg-2">data</span> cable.
              Tap <span className="font-medium text-fg-2">Allow</span> on the RSA prompt.
            </li>
            <li>
              3. Wait for <span className="font-medium text-good">PC Connected</span>{' '}
              above, then tap the button below. Keep the cable connected until it
              says wireless is ready.
            </li>
          </ol>

          <button
            type="button"
            onClick={onSetupWireless}
            disabled={!isNative || !isConnected || wirelessPending}
            className="vt-btn vt-btn-primary mt-3 w-full justify-center disabled:cursor-not-allowed disabled:opacity-45"
          >
            {wirelessPending ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : wirelessReady ? (
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Wifi className="h-4 w-4" aria-hidden="true" />
            )}
            <span>
              {wirelessPending
                ? 'Setting up wireless…'
                : wirelessReady
                  ? 'Re-run wireless setup'
                  : 'Set up wireless automatically'}
            </span>
          </button>

          {!isNative && (
            <p className="mt-2 text-[10.5px] leading-snug text-fg-3">
              One-tap setup runs from the Android APK, where the USB bridge is available.
            </p>
          )}
          {!isConnected && isNative && !wirelessPending && (
            <p className="mt-2 text-[10.5px] leading-snug text-warn">
              Connect the USB cable first. The button activates when the PC bridge is online.
            </p>
          )}
          {wirelessPending && pcStatus.wirelessMessage && (
            <p className="mt-2 text-[10.5px] leading-snug text-warn">
              {pcStatus.wirelessMessage}
            </p>
          )}
          {wirelessReady && (
            <div className="vt-tile mt-3 flex items-start gap-2 p-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-good" aria-hidden="true" />
              <div className="min-w-0 text-[10.5px] leading-snug text-fg-3">
                <p className="font-medium text-fg-2">
                  Wireless ready{pcStatus.wirelessEndpoint ? ` at ${pcStatus.wirelessEndpoint}` : ''}.
                </p>
                <p>You can unplug the USB cable now.</p>
              </div>
            </div>
          )}
          {pcStatus.wirelessState === 'error' && pcStatus.wirelessMessage && (
            <p className="mt-2 text-[10.5px] leading-snug text-bad">
              {pcStatus.wirelessMessage}
            </p>
          )}

          <details className="mt-3 text-[10.5px] leading-snug text-fg-3">
            <summary className="cursor-pointer font-medium text-fg-2">
              Manual fallback (Android Wireless debugging)
            </summary>
            <ol className="mt-2 space-y-1.5">
              <li>1. Turn on Wireless debugging and open “Pair device with pairing code”.</li>
              <li>
                2. On the PC, open Start → VoiceTyperPC → Pair phone (first time),
                choose option 1, and enter the IP:port and 6-digit code.
              </li>
              <li>3. Keep both devices on the same Wi-Fi network.</li>
            </ol>
          </details>
        </div>

        <div className="border-t border-line pt-4">
          <div className="flex items-center gap-2">
            <Wifi className="h-4 w-4 text-accent" aria-hidden="true" />
            <h3 className="text-[12.5px] font-semibold text-fg">
              3. Unplug and go wireless
            </h3>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-fg-3">
            {wirelessReady
              ? 'The cable is no longer needed. The app stays on the same ws://localhost:8765 tunnel and reconnects automatically.'
              : 'After wireless is ready, unplug the cable. The app keeps using ws://localhost:8765 through the saved ADB tunnel and reconnects by itself after Wi-Fi drops or a PC restart.'}
          </p>
          <p className="mt-2 text-[10.5px] leading-snug text-fg-3">
            If your router gives the phone a new IP address, plug in USB once and run the
            setup again. The PC saves only the IP:port, never your ADB key.
          </p>
        </div>
      </section>

      <section
        aria-label="Bridge details and Direct Mic"
        className="vt-card flex flex-col justify-between gap-5 p-4 sm:p-5 lg:col-span-5"
      >
        <div className="space-y-4">
          <div className="vt-tile p-3.5">
            <div className="flex items-center gap-2 text-[11.5px] font-semibold text-fg-2">
              <Monitor className="h-4 w-4 text-accent" aria-hidden="true" />
              <span>What the installer sets up</span>
            </div>
            <ul className="mt-2.5 space-y-2 text-[11px] leading-relaxed text-fg-3">
              <li>
                <span className="font-mono text-fg-2">VoiceTyperPCBridge.exe</span> —
                starts at login and listens on port 8765.
              </li>
              <li>
                Bundled <span className="font-mono text-fg-2">adb.exe</span> — creates
                the reverse tunnel and rediscovers the phone after Wi-Fi drops.
              </li>
              <li>
                Windows typing, clipboard paste and voice-command hotkeys work without
                any extra drivers.
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-[12.5px] font-semibold text-fg">
              Direct Mic mode (optional)
            </h3>
            <p className="mt-1 text-[11px] leading-relaxed text-fg-3">
              Routing phone audio into Discord, Zoom, Meet or OBS needs the free{' '}
              <span className="font-medium text-fg-2">VB-CABLE</span> driver from{' '}
              <span className="font-mono text-fg-2">vb-cable.com</span>. It is not
              bundled because its license does not allow that. Install it, reboot,
              then select <span className="font-medium text-fg-2">CABLE Output</span>{' '}
              as the microphone in your app.
            </p>
          </div>
        </div>

        <div className="space-y-4 border-t border-line pt-4">
          <div>
            <label
              htmlFor="ws-endpoint-input"
              className="block text-[11px] font-medium text-fg-2"
            >
              Advanced: bridge WebSocket endpoint
            </label>
            <div className="mt-2 flex gap-2">
              <input
                id="ws-endpoint-input"
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                className="vt-input min-w-0 flex-1 font-mono text-[11px]"
              />
              <button
                type="button"
                onClick={handleSaveUrl}
                className="vt-btn vt-btn-primary shrink-0 px-3"
              >
                Apply
              </button>
            </div>
            <p className="mt-1.5 text-[10.5px] leading-snug text-fg-3">
              Default <span className="font-mono text-fg-2">ws://localhost:8765</span>.
              Only change this if you deliberately use a different tunnel.
            </p>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2">
              <Gauge className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[12px] font-medium text-fg">Performance mode</p>
                <p className="text-[10.5px] leading-snug text-fg-3">
                  Lite drops blur and soft shadows on low-power devices.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={liteMode}
              aria-label="Toggle lite performance mode"
              onClick={handleLiteToggle}
              className="vt-switch"
            >
              <span className="vt-switch-knob" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
