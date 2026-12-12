import { useState } from 'react';
import { Gauge, Monitor, Smartphone, Wifi } from 'lucide-react';

interface PcSetupGuideProps {
  wsUrl: string;
  onWsUrlChange: (url: string) => void;
  onReconnect: () => void;
}

export function PcSetupGuide({
  wsUrl,
  onWsUrlChange,
  onReconnect,
}: PcSetupGuideProps) {
  const [urlInput, setUrlInput] = useState(wsUrl);
  const [liteMode, setLiteMode] = useState(
    () => document.documentElement.dataset.perf === 'lite'
  );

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
            <Smartphone className="h-4 w-4 text-accent" aria-hidden="true" />
            <h3 className="text-[12.5px] font-semibold text-fg">
              2. Pair this phone once
            </h3>
          </div>
          <ol className="mt-2.5 space-y-2 text-[11.5px] leading-relaxed text-fg-3">
            <li>
              1. Keep the phone and PC on the same Wi-Fi network.
            </li>
            <li>
              2. Phone: Settings → System → Developer options →{' '}
              <span className="font-medium text-fg-2">Wireless debugging</span> → ON.
            </li>
            <li>
              3. Tap <span className="font-medium text-fg-2">Pair device with pairing code</span>.
              Keep that screen open; it shows an IP:port and a 6-digit code.
            </li>
            <li>
              4. PC: Start menu → VoiceTyperPC →{' '}
              <span className="font-medium text-fg-2">Pair phone (first time)</span>.
              Enter the IP:port and the code, then accept the RSA prompt on the phone.
            </li>
          </ol>
        </div>

        <div className="border-t border-line pt-4">
          <div className="flex items-center gap-2">
            <Wifi className="h-4 w-4 text-accent" aria-hidden="true" />
            <h3 className="text-[12.5px] font-semibold text-fg">
              3. Open this app
            </h3>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-fg-3">
            It connects automatically through the ADB tunnel at{' '}
            <span className="font-mono text-fg-2">ws://localhost:8765</span>. If the
            PC was off, start it and the app reconnects when Wi-Fi returns. You can
            also tap <span className="font-medium text-fg-2">Reconnect</span> in the
            header.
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
