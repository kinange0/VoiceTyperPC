import {
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  AudioLines,
  Check,
  ChevronDown,
  Keyboard,
  Mic,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import type {
  ForegroundServiceState,
  SmartToggleState,
  TranscriptEntry,
  TyperCaptureMode,
} from '../store/voiceSlice';
import { formatCommandLabel } from '../utils/voiceCommands';
import type { LanguageCode } from '../utils/wsProtocol';

interface TyperWorkspaceProps {
  language: LanguageCode;
  captureMode: TyperCaptureMode;
  isListening: boolean;
  audioLevel: number;
  interimTranscript: string;
  entries: TranscriptEntry[];
  smartToggle: SmartToggleState;
  foregroundService: ForegroundServiceState;
  aiServerAvailable: boolean;
  onLanguageChange: (lang: LanguageCode) => void;
  onCaptureModeChange: (mode: TyperCaptureMode) => void;
  onStartSpeech: (continuous: boolean) => void;
  onStopSpeech: () => void;
  onToggleSmartMaster: () => void;
  onUpdateSmartOption: (
    key: 'autoPunctuation' | 'slangClean' | 'voiceCommands',
    value: boolean
  ) => void;
  onToggleForeground: (enabled: boolean) => void;
  onSendTestPhrase: (text: string) => void;
  onClearEntries: () => void;
}

const LANGUAGES: Array<{ code: LanguageCode; label: string; region: string }> = [
  { code: 'sw-TZ', label: 'Kiswahili', region: 'sw-TZ' },
  { code: 'sw-KE', label: 'Swahili/Sheng', region: 'sw-KE' },
  { code: 'en-US', label: 'English', region: 'en-US' },
];

const QUICK_SAMPLES = [
  'Habari za asubuhi ndugu mstari mpya',
  'Niko njiani sasa hivi plz nukta',
  'Kwani mambo vipi leo',
  'Futa',
];

const RING_RADIUS = 92;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function TyperWorkspace({
  language,
  captureMode,
  isListening,
  audioLevel,
  interimTranscript,
  entries,
  smartToggle,
  foregroundService,
  aiServerAvailable,
  onLanguageChange,
  onCaptureModeChange,
  onStartSpeech,
  onStopSpeech,
  onToggleSmartMaster,
  onUpdateSmartOption,
  onToggleForeground,
  onSendTestPhrase,
  onClearEntries,
}: TyperWorkspaceProps) {
  const [draftText, setDraftText] = useState('');
  const holdingRef = useRef(false);
  const handsFree = captureMode === 'continuous';

  const handleSubmitDraft = (e: FormEvent) => {
    e.preventDefault();
    if (!draftText.trim()) return;
    onSendTestPhrase(draftText);
    setDraftText('');
  };

  // A press owns the pointer until release. Without capture, a finger drifting
  // a few pixels off the circle fires pointerleave and cuts the recording short.
  const handlePointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (handsFree) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    if (holdingRef.current) return;
    holdingRef.current = true;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Older WebViews omit pointer capture; release still arrives on the button.
    }
    onStartSpeech(false);
  };

  const releaseHold = () => {
    if (!holdingRef.current) return;
    holdingRef.current = false;
    onStopSpeech();
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (handsFree) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Already released by the engine.
    }
    releaseHold();
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (handsFree) return;
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (e.repeat || holdingRef.current) return;
    holdingRef.current = true;
    onStartSpeech(false);
  };

  const handleKeyUp = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (handsFree) return;
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    releaseHold();
  };

  const toggleHandsFreeSession = () => {
    if (isListening) onStopSpeech();
    else onStartSpeech(true);
  };

  const level = Math.max(0, Math.min(100, audioLevel));
  const ringOffset = RING_CIRCUMFERENCE * (1 - level / 100);

  const heroLabel = handsFree
    ? isListening
      ? 'Stop'
      : 'Start'
    : isListening
      ? 'Listening'
      : 'Hold';
  const heroSub = handsFree
    ? isListening
      ? 'tap to stop'
      : 'hands-free'
    : isListening
      ? 'release to send'
      : 'to dictate';

  const hint = handsFree
    ? isListening
      ? 'Listening continuously. It keeps the mic open between pauses.'
      : 'Tap the circle once. The mic stays open until you stop it.'
    : 'Hold anywhere on the circle, speak, then release to send.';

  const HeroIcon = handsFree && isListening ? Square : handsFree ? Mic : isListening ? AudioLines : Mic;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-6">
      <section
        aria-label="Voice Typer Controls"
        className="vt-card-hero order-1 flex flex-col gap-4 p-4 sm:p-5 lg:col-span-5"
      >
        <div>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[13px] font-semibold text-fg">Capture mode</h2>
            <span className="vt-chip">{handsFree ? 'Hands-free' : 'Push to talk'}</span>
          </div>
          <div className="vt-seg mt-2" role="tablist" aria-label="Capture mode">
            <button
              type="button"
              role="tab"
              aria-selected={captureMode === 'ptt'}
              onClick={() => onCaptureModeChange('ptt')}
              className="vt-seg-item"
            >
              Push-to-Talk
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={captureMode === 'continuous'}
              onClick={() => onCaptureModeChange('continuous')}
              className="vt-seg-item"
            >
              Hands-Free
            </button>
          </div>
        </div>

        <div className="flex flex-col items-center gap-3 pt-1">
          <button
            type="button"
            data-listening={isListening}
            aria-label={
              handsFree
                ? isListening
                  ? 'Stop hands-free listening'
                  : 'Start hands-free listening'
                : 'Hold to dictate'
            }
            aria-pressed={isListening}
            onPointerDown={handlePointerDown}
            onPointerUp={handlePointerUp}
            onClick={handsFree ? toggleHandsFreeSession : undefined}
            onKeyDown={handleKeyDown}
            onKeyUp={handleKeyUp}
            onBlur={undefined}
            onContextMenu={(e) => e.preventDefault()}
            className="vt-ptt"
          >
            <span className="vt-ptt-halo" aria-hidden="true" />
            <svg className="vt-ptt-ring" viewBox="0 0 200 200" aria-hidden="true">
              <circle
                cx="100"
                cy="100"
                r={RING_RADIUS}
                fill="none"
                stroke="rgba(255,255,255,0.07)"
                strokeWidth="3"
              />
              <circle
                cx="100"
                cy="100"
                r={RING_RADIUS}
                fill="none"
                stroke="var(--color-accent)"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={ringOffset}
                opacity={isListening ? 1 : 0.3}
                style={{ transition: 'stroke-dashoffset 90ms linear' }}
              />
            </svg>
            <span className="vt-ptt-face">
              <HeroIcon className="h-7 w-7" aria-hidden="true" />
              <span className="vt-ptt-label">{heroLabel}</span>
              <span className="vt-ptt-sub">{heroSub}</span>
            </span>
          </button>

          <p className="max-w-[260px] text-center text-[11px] leading-snug text-fg-3">
            {hint}
          </p>
        </div>

        <div className="vt-tile flex items-center justify-between gap-3 px-3 py-2">
          <span className="flex items-center gap-1.5 text-[11px] text-fg-2">
            <span
              className={`h-1.5 w-1.5 rounded-full ${isListening ? 'bg-accent' : 'bg-ink-600'}`}
              aria-hidden="true"
            />
            {isListening ? 'Mic active' : 'Mic idle'}
          </span>
          <span className="flex items-center gap-2">
            <span
              className="h-1.5 w-20 overflow-hidden rounded-full bg-ink-700"
              aria-hidden="true"
            >
              <span
                className="block h-full rounded-full bg-accent transition-[width] duration-75"
                style={{ width: `${level}%` }}
              />
            </span>
            <span className="w-8 text-right font-mono text-[10.5px] tabular-nums text-fg-3">
              {level}%
            </span>
          </span>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[13px] font-semibold text-fg">Language</h2>
            <span className="vt-chip">Speech engine</span>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {LANGUAGES.map((item) => {
              const active = language === item.code;
              return (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => onLanguageChange(item.code)}
                  data-active={active}
                  aria-pressed={active}
                  className="vt-lang"
                >
                  <span className="block truncate text-[11.5px] font-semibold leading-tight text-fg">
                    {item.label}
                  </span>
                  <span className="mt-0.5 block font-mono text-[10px] tracking-wide text-fg-3">
                    {item.region}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <details className="vt-details border-t border-line pt-2">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-1 text-[12px] font-medium text-fg-2">
            <span className="flex min-w-0 items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
              <span className="truncate">Smart cleanup &amp; background</span>
            </span>
            <span className="flex shrink-0 items-center gap-2">
              <span className="vt-chip">
                {smartToggle.enabled ? 'Cleanup on' : 'Cleanup off'}
              </span>
              <ChevronDown
                className="vt-details-chevron h-4 w-4 text-fg-3 transition-transform"
                aria-hidden="true"
              />
            </span>
          </summary>

          <div className="mt-2 space-y-1.5">
            <div className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.025] px-3 py-2.5">
              <div className="min-w-0">
                <p className="text-[12px] font-medium text-fg">Smart Cleanup</p>
                <p className="truncate text-[10.5px] text-fg-3">
                  {aiServerAvailable
                    ? 'AI-assisted + offline fallback'
                    : 'Instant offline rules'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={smartToggle.enabled}
                aria-label="Toggle Smart Cleanup"
                onClick={onToggleSmartMaster}
                className="vt-switch"
              >
                <span className="vt-switch-knob" />
              </button>
            </div>

            {smartToggle.enabled && (
              <div className="space-y-0.5">
                <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 text-[11.5px] text-fg-2 hover:bg-white/[0.03]">
                  <span>Auto-punctuation &amp; capitalization</span>
                  <input
                    type="checkbox"
                    checked={smartToggle.autoPunctuation}
                    onChange={(e) =>
                      onUpdateSmartOption('autoPunctuation', e.target.checked)
                    }
                    className="vt-check"
                  />
                </label>
                <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 text-[11.5px] text-fg-2 hover:bg-white/[0.03]">
                  <span>Slang &amp; Swanglish cleaning</span>
                  <input
                    type="checkbox"
                    checked={smartToggle.slangClean}
                    onChange={(e) => onUpdateSmartOption('slangClean', e.target.checked)}
                    className="vt-check"
                  />
                </label>
                <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 text-[11.5px] text-fg-2 hover:bg-white/[0.03]">
                  <span>Voice commands (“Futa”, “Mstari mpya”, “Nukta”)</span>
                  <input
                    type="checkbox"
                    checked={smartToggle.voiceCommands}
                    onChange={(e) =>
                      onUpdateSmartOption('voiceCommands', e.target.checked)
                    }
                    className="vt-check"
                  />
                </label>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.025] px-3 py-2.5">
              <div className="flex min-w-0 items-start gap-2">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-good" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-[12px] font-medium text-fg">Background persistence</p>
                  <p className="text-[10.5px] leading-snug text-fg-3">
                    {foregroundService.active
                      ? 'Notification & wake lock active'
                      : 'Keep running when the screen locks'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={foregroundService.enabled}
                aria-label="Toggle Background Persistence"
                onClick={() => onToggleForeground(!foregroundService.enabled)}
                className="vt-switch"
              >
                <span className="vt-switch-knob" />
              </button>
            </div>
          </div>
        </details>

        {/* Voice command reference — visible so users know what they can say. */}
        <details className="vt-details border-t border-line pt-2">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-1 text-[12px] font-medium text-fg-2">
            <span className="flex min-w-0 items-center gap-2">
              <Keyboard className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
              <span className="truncate">Voice commands (say any of these)</span>
            </span>
            <ChevronDown className="vt-details-chevron h-4 w-4 text-fg-3 transition-transform" aria-hidden="true" />
          </summary>
          <div className="mt-2 space-y-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="rounded-lg bg-white/[0.02] px-2.5 py-2">
                <p className="text-[10.5px] font-semibold text-fg-3 uppercase tracking-wider mb-1">Clear &amp; delete</p>
                <p className="text-[11px] leading-relaxed text-fg"><strong>futampaka / futa yote / clear all</strong> → wipe everything</p>
                <p className="text-[11px] leading-relaxed text-fg"><strong>futa / futa neno / delete / backspace</strong> → delete last word</p>
              </div>
              <div className="rounded-lg bg-white/[0.02] px-2.5 py-2">
                <p className="text-[10.5px] font-semibold text-fg-3 uppercase tracking-wider mb-1">New line &amp; send</p>
                <p className="text-[11px] leading-relaxed text-fg"><strong>mstari mpya / vuka msari / new line</strong> → press Enter</p>
                <p className="text-[11px] leading-relaxed text-fg"><strong>tuma / send / submit</strong> → submit text</p>
              </div>
              <div className="rounded-lg bg-white/[0.02] px-2.5 py-2">
                <p className="text-[10.5px] font-semibold text-fg-3 uppercase tracking-wider mb-1">Punctuation</p>
                <p className="text-[11px] leading-relaxed text-fg"><strong>nukta / period / full stop</strong> → insert .</p>
                <p className="text-[11px] leading-relaxed text-fg"><strong>mkato / koma / comma</strong> → insert ,</p>
                <p className="text-[11px] leading-relaxed text-fg"><strong>swali / question mark</strong> → insert ?</p>
              </div>
              <div className="rounded-lg bg-white/[0.02] px-2.5 py-2">
                <p className="text-[10.5px] font-semibold text-fg-3 uppercase tracking-wider mb-1">How to say it</p>
                <p className="text-[11px] leading-relaxed text-fg">Say the command alone, or at the end of a sentence: <em>"Mambo vipi mstari mpya"</em></p>
                <p className="text-[11px] leading-relaxed text-fg-3">Voice commands must be ON in Smart Cleanup.</p>
              </div>
            </div>
          </div>
        </details>
      </section>

      <section
        aria-label="Live Transcript and Quick Dictation"
        className="vt-card order-2 flex flex-col gap-4 p-4 sm:p-5 lg:col-span-7 lg:min-h-0"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
          <div className="min-w-0">
            <h2 className="font-display text-[15px] font-semibold text-fg">
              Live transcript
            </h2>
            <p className="mt-0.5 text-[11px] text-fg-3">
              Utterances land at your Windows cursor over port 8765.
            </p>
          </div>
          {entries.length > 0 && (
            <button
              type="button"
              onClick={onClearEntries}
              className="vt-btn vt-btn-ghost shrink-0 px-2.5 text-[11px]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Clear</span>
            </button>
          )}
        </div>

        {interimTranscript && (
          <div
            role="status"
            className="rounded-xl border border-accent/30 bg-accent/[0.08] px-3 py-2 text-[13px] leading-snug text-accent-strong"
          >
            <span className="mr-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-accent">
              Live
            </span>
            {interimTranscript}
          </div>
        )}

        <div
          role="log"
          aria-live="polite"
          aria-relevant="additions"
          aria-label="Transcript history"
          className="max-h-[44vh] min-h-[200px] space-y-2 overflow-y-auto overscroll-contain pr-0.5 lg:max-h-none lg:min-h-0 lg:flex-1"
        >
          {entries.length === 0 ? (
            <div className="flex min-h-[200px] flex-col items-center justify-center rounded-xl border border-dashed border-line-strong px-6 text-center">
              <Mic className="h-6 w-6 text-fg-3" aria-hidden="true" />
              <p className="mt-2 text-[13px] font-medium text-fg-2">No transcripts yet</p>
              <p className="mt-1 max-w-[280px] text-[11px] leading-snug text-fg-3">
                Hold the circle, switch to Hands-Free, or send a test phrase below.
              </p>
            </div>
          ) : (
            entries.map((entry) => (
              <article
                key={entry.id}
                className="rounded-xl border border-line bg-ink-900/70 px-3 py-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] uppercase tracking-[0.06em] text-fg-3">
                  <div className="flex items-center gap-2 font-mono tabular-nums">
                    <span>{entry.language}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {new Date(entry.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {entry.usedAi && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-accent">Smart</span>
                      </>
                    )}
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 font-semibold ${
                      entry.deliveryStatus === 'sent' ? 'text-good' : 'text-fg-3'
                    }`}
                  >
                    {entry.deliveryStatus === 'sent' && (
                      <Check className="h-3 w-3" aria-hidden="true" />
                    )}
                    {entry.deliveryStatus === 'sent' ? 'Typed on PC' : 'Preview only'}
                  </span>
                </div>

                {entry.finalText && (
                  <p className="mt-1 text-[13.5px] leading-relaxed text-fg">
                    {entry.finalText}
                  </p>
                )}

                {entry.command && (
                  <p className="mt-1 font-mono text-[11px] text-accent">
                    Command · {formatCommandLabel(entry.command)}
                  </p>
                )}
              </article>
            ))
          )}
        </div>

        <div className="border-t border-line pt-3">
          <form onSubmit={handleSubmitDraft} className="flex min-w-0 gap-2">
            <label htmlFor="quick-test-input" className="sr-only">
              Quick test dictation phrase
            </label>
            <input
              id="quick-test-input"
              type="text"
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              placeholder="Test phrase (e.g. Habari mstari mpya)…"
              className="vt-input min-w-0 flex-1"
            />
            <button
              type="submit"
              className="vt-btn vt-btn-primary shrink-0 px-3.5"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Send</span>
            </button>
          </form>

          <div className="mt-2 flex gap-1.5 overflow-x-auto overscroll-x-contain pb-0.5">
            {QUICK_SAMPLES.map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => onSendTestPhrase(sample)}
                className="vt-btn vt-btn-ghost shrink-0 px-2.5 text-[11px] font-medium text-fg-3 hover:text-fg"
              >
                {sample}
              </button>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
