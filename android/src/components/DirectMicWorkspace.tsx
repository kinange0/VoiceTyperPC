import { Mic, MicOff, ShieldCheck, Volume2, VolumeX } from 'lucide-react';
import type { ForegroundServiceState, PcCompanionStatus } from '../store/voiceSlice';

interface DirectMicWorkspaceProps {
  isStreamingMic: boolean;
  isMuted: boolean;
  micGain: number;
  audioLevel: number;
  packetsSent: number;
  bytesSent: number;
  foregroundService: ForegroundServiceState;
  pcStatus: PcCompanionStatus;
  onStartStream: () => void;
  onStopStream: () => void;
  onToggleMute: () => void;
  onGainChange: (gain: number) => void;
  onToggleForeground: (enabled: boolean) => void;
}

const METER_SEGMENTS = 24;

export function DirectMicWorkspace({
  isStreamingMic,
  isMuted,
  micGain,
  audioLevel,
  packetsSent,
  bytesSent,
  foregroundService,
  pcStatus,
  onStartStream,
  onStopStream,
  onToggleMute,
  onGainChange,
  onToggleForeground,
}: DirectMicWorkspaceProps) {
  const activeSegments = Math.round((audioLevel / 100) * METER_SEGMENTS);
  const kilobytes = (bytesSent / 1024).toFixed(1);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-6">
      <section
        aria-label="Direct Microphone Stream Controls"
        className="vt-card-hero flex flex-col gap-5 p-4 sm:p-5 lg:col-span-6"
      >
        <div>
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-[15px] font-semibold text-fg">
              Wireless PCM microphone
            </h2>
            <span className="vt-chip">{isStreamingMic ? 'Live' : 'Idle'}</span>
          </div>
          <p className="mt-1 text-[11px] leading-snug text-fg-3">
            Uncompressed 16 kHz, 16-bit mono PCM frames to Windows VB-CABLE Input.
          </p>
        </div>

        <div className="vt-tile p-3.5">
          <div className="flex items-center justify-between text-[11px] text-fg-3">
            <span>Input level</span>
            <span className="font-mono tabular-nums text-fg-2">
              {isMuted ? 'MUTED' : `${audioLevel}%`}
            </span>
          </div>

          <div
            role="meter"
            aria-label="Microphone audio input level"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={isMuted ? 0 : audioLevel}
            className="mt-2.5 grid grid-cols-24 gap-1"
          >
            {Array.from({ length: METER_SEGMENTS }).map((_, index) => {
              const lit = !isMuted && index < activeSegments;
              let colorClass = 'bg-ink-700';
              if (lit) {
                if (index >= 20) colorClass = 'bg-bad';
                else if (index >= 14) colorClass = 'bg-accent';
                else colorClass = 'bg-good';
              }
              return (
                <div
                  key={index}
                  className={`h-8 rounded-sm transition-colors duration-75 ${colorClass}`}
                />
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => (isStreamingMic ? onStopStream() : onStartStream())}
            className={`vt-btn w-full py-3 sm:col-span-2 ${
              isStreamingMic ? 'vt-btn-danger' : 'vt-btn-primary'
            }`}
          >
            {isStreamingMic ? (
              <>
                <MicOff className="h-5 w-5" aria-hidden="true" />
                <span>Stop Direct Mic Stream</span>
              </>
            ) : (
              <>
                <Mic className="h-5 w-5" aria-hidden="true" />
                <span>Start Direct Mic Stream</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-pressed={isMuted}
            className={`vt-btn w-full py-3 ${
              isMuted ? 'vt-btn-primary' : 'vt-btn-soft'
            }`}
          >
            {isMuted ? (
              <>
                <VolumeX className="h-4 w-4" aria-hidden="true" />
                <span>Unmute</span>
              </>
            ) : (
              <>
                <Volume2 className="h-4 w-4" aria-hidden="true" />
                <span>Mute</span>
              </>
            )}
          </button>
        </div>

        <div className="border-t border-line pt-4">
          <div className="flex items-center justify-between text-[11px]">
            <label htmlFor="mic-gain-range" className="font-medium text-fg-2">
              Pre-amp gain boost
            </label>
            <span className="font-mono tabular-nums text-accent">
              {micGain.toFixed(1)}x
            </span>
          </div>
          <input
            id="mic-gain-range"
            type="range"
            min={0.5}
            max={2.5}
            step={0.1}
            value={micGain}
            onChange={(e) => onGainChange(Number(e.target.value))}
            className="mt-2 h-2 w-full cursor-pointer accent-[var(--color-accent)]"
          />
        </div>
      </section>

      <section
        aria-label="Audio Stream Routing and Persistence"
        className="vt-card flex flex-col justify-between gap-5 p-4 sm:p-5 lg:col-span-6"
      >
        <div>
          <h2 className="font-display text-[15px] font-semibold text-fg">
            Audio routing &amp; stream metrics
          </h2>
          <p className="mt-1 text-[11px] leading-snug text-fg-3">
            Zero-transcoding PCM engineered for minimal Pixel and PC CPU load.
          </p>

          <dl className="mt-4 grid grid-cols-2 gap-2.5">
            <div className="vt-tile p-3">
              <dt className="text-[10.5px] uppercase tracking-[0.06em] text-fg-3">
                Format
              </dt>
              <dd className="mt-1 font-mono text-[13px] font-semibold text-fg tabular-nums">
                16 kHz · 16-bit
              </dd>
            </div>
            <div className="vt-tile p-3">
              <dt className="text-[10.5px] uppercase tracking-[0.06em] text-fg-3">
                PC audio target
              </dt>
              <dd className="mt-1 truncate font-mono text-[13px] font-semibold text-fg">
                {pcStatus.vbCableDevice ?? 'CABLE Input'}
              </dd>
            </div>
            <div className="vt-tile p-3">
              <dt className="text-[10.5px] uppercase tracking-[0.06em] text-fg-3">
                Packets
              </dt>
              <dd className="mt-1 font-mono text-[13px] font-semibold text-fg tabular-nums">
                {packetsSent.toLocaleString()}
              </dd>
            </div>
            <div className="vt-tile p-3">
              <dt className="text-[10.5px] uppercase tracking-[0.06em] text-fg-3">
                Transferred
              </dt>
              <dd className="mt-1 font-mono text-[13px] font-semibold text-fg tabular-nums">
                {kilobytes} KB
              </dd>
            </div>
          </dl>
        </div>

        <div className="border-t border-line pt-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-good" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[12px] font-medium text-fg">
                  Keep streaming with screen off
                </p>
                <p className="text-[10.5px] leading-snug text-fg-3">
                  Runs the Android microphone foreground service.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={foregroundService.enabled}
              aria-label="Keep Direct Mic streaming in background"
              onClick={() => onToggleForeground(!foregroundService.enabled)}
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
