import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Keyboard, Mic, Radio, X } from 'lucide-react';
import { DirectMicWorkspace } from './components/DirectMicWorkspace';
import { PcSetupGuide } from './components/PcSetupGuide';
import { MobileBottomNav, TopBar } from './components/TopBar';
import { TyperWorkspace } from './components/TyperWorkspace';
import {
  useVoiceBridgeController,
  type BridgeNotice,
} from './hooks/useVoiceBridgeController';
import { isAndroidNative } from './native/voiceBridge';
import { useAppDispatch, useAppSelector } from './store';
import {
  clearEntries,
  setActiveMode,
  setActiveTab,
  setForegroundEnabled,
  setLanguage,
  setMicGain,
  setMuted,
  setTyperCaptureMode,
  setWsUrl,
  toggleSmartMaster,
  updateSmartOption,
  type TyperCaptureMode,
} from './store/voiceSlice';
import type { BridgeMode, LanguageCode } from './utils/wsProtocol';

const NOTICE_TONE: Record<BridgeNotice['level'], string> = {
  error: 'border-l-bad text-rose-50',
  warning: 'border-l-warn text-amber-50',
  info: 'border-l-good text-fg-2',
};

const CONNECTION_LABEL = {
  connected: 'Connected',
  connecting: 'Connecting…',
  disconnected: 'Disconnected',
  error: 'Connection Error',
} as const;

export default function App() {
  const dispatch = useAppDispatch();
  const state = useAppSelector((s) => s.voice);
  const [notice, setNotice] = useState<BridgeNotice | null>(null);

  const handleNotice = useCallback((nextNotice: BridgeNotice) => {
    setNotice(nextNotice);
  }, []);

  // A notice describes one attempt. Leaving a stale "no words matched" banner on
  // screen after later dictations succeed makes a working app look broken.
  useEffect(() => {
    if (!notice) return;
    const ttl = notice.level === 'info' ? 4500 : 8000;
    const timer = window.setTimeout(() => setNotice(null), ttl);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const controller = useVoiceBridgeController(handleNotice);
  const theme = useAppSelector((s) => s.voice.theme);

  const handleModeSwitch = (mode: BridgeMode) => {
    if (state.activeMode === mode) return;
    controller.notifyModeChange(mode);
    dispatch(setActiveMode(mode));
  };

  const handleConnectToggle = () => {
    if (state.connectionStatus === 'connected' || state.connectionStatus === 'connecting') {
      controller.disconnect();
    } else {
      controller.connect();
    }
  };

  const handleForegroundToggle = (enabled: boolean) => {
    dispatch(setForegroundEnabled(enabled));
    if (enabled) {
      void controller.startForegroundPersistence(state.activeMode);
    } else {
      void controller.stopForegroundPersistence();
    }
  };

  // Switching capture mode or language while the recognizer is running would
  // leave a native session alive that the new UI no longer represents.
  const handleCaptureModeChange = (mode: TyperCaptureMode) => {
    if (mode === state.typerCaptureMode) return;
    if (state.isListening) void controller.stopSpeechCapture();
    dispatch(setTyperCaptureMode(mode));
  };

  const handleLanguageChange = (lang: LanguageCode) => {
    if (lang === state.language) return;
    if (state.isListening) void controller.stopSpeechCapture();
    dispatch(setLanguage(lang));
  };

  const isConnected = state.connectionStatus === 'connected';
  const isConnecting = state.connectionStatus === 'connecting';
  const runtimeLabel = isAndroidNative() ? 'Pixel 7a' : 'Browser preview';
  const showModeSwitch = state.activeTab === 'bridge';

  const statusDotClass = isConnected
    ? 'bg-good'
    : state.connectionStatus === 'connecting'
      ? 'bg-warn'
      : state.connectionStatus === 'error'
        ? 'bg-bad'
        : 'bg-ink-600';

  const title =
    state.activeTab === 'bridge'
      ? state.activeMode === 'typer'
        ? 'Wireless Voice & Microphone Bridge'
        : 'Wireless PCM Microphone'
      : 'Windows PC Companion & ADB Setup';

  const mobileTitle =
    state.activeTab === 'bridge'
      ? state.activeMode === 'typer'
        ? 'Voice Typer'
        : 'Direct Mic'
      : 'PC Setup';

  return (
    <div className={`vt-app vt-pb-safe text-fg ${theme === 'light' ? 'theme-light' : ''}`}>
      <TopBar
        activeTab={state.activeTab}
        onSelectTab={(tab) => dispatch(setActiveTab(tab))}
        connectionStatus={state.connectionStatus}
        wsUrl={state.wsUrl}
        onConnectToggle={handleConnectToggle}
      />

      <main className="mx-auto w-full max-w-6xl px-3 pt-4 sm:px-6 sm:pt-6 lg:px-8">
        <div className="mb-3 flex flex-col gap-3 sm:mb-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <p className="truncate text-[10px] font-semibold uppercase tracking-[0.16em] text-fg-3">
              {runtimeLabel} · ADB 8765
            </p>
            <h1 className="mt-0.5 truncate font-display text-[17px] font-semibold tracking-tight text-fg sm:text-2xl">
              <span className="sm:hidden">{mobileTitle}</span>
              <span className="hidden sm:inline">{title}</span>
            </h1>
          </div>

          {showModeSwitch && (
            <div
              role="tablist"
              aria-label="Bridge operating mode"
              className="vt-seg w-full sm:w-[332px] sm:shrink-0"
            >
              <button
                type="button"
                role="tab"
                aria-selected={state.activeMode === 'typer'}
                onClick={() => handleModeSwitch('typer')}
                className="vt-seg-item"
              >
                <Keyboard className="h-4 w-4" aria-hidden="true" />
                <span>Voice-to-Text</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={state.activeMode === 'mic'}
                onClick={() => handleModeSwitch('mic')}
                className="vt-seg-item"
              >
                <Mic className="h-4 w-4" aria-hidden="true" />
                <span>Direct Mic</span>
              </button>
            </div>
          )}
        </div>

        <div className="vt-status mb-4 overflow-hidden">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="relative grid h-3 w-3 shrink-0 place-items-center"
              aria-hidden="true"
            >
              {isConnecting && (
                <span className="absolute inset-0 rounded-full border border-warn/30 border-t-warn animate-spin" />
              )}
              <span className={`h-2 w-2 rounded-full ${statusDotClass}`} />
            </span>
            <span className="min-w-[104px] truncate text-[12px] font-semibold text-fg">
              PC {CONNECTION_LABEL[state.connectionStatus]}
            </span>
            {state.lastLatencyMs !== null && (
              <span className="vt-chip min-w-[72px] shrink-0 justify-center font-mono">
                RTT {state.lastLatencyMs} ms
              </span>
            )}
            {state.foregroundService.active && (
              <span className="vt-chip shrink-0 text-good">FG</span>
            )}
          </div>

          <div className="flex min-w-0 items-center gap-2 font-mono text-[10.5px] text-fg-3">
            <span className="truncate">{state.wsUrl}</span>
            <span
              className="ml-auto min-w-0 truncate text-right"
              title={state.connectionError ?? 'ADB 8765'}
            >
              {state.connectionError ?? 'ADB 8765'}
            </span>
          </div>
        </div>

        {state.activeTab === 'bridge' ? (
          state.activeMode === 'typer' ? (
            <TyperWorkspace
              language={state.language}
              captureMode={state.typerCaptureMode}
              isListening={state.isListening}
              audioLevel={state.audioLevel}
              interimTranscript={state.interimTranscript}
              entries={state.entries}
              smartToggle={state.smartToggle}
              foregroundService={state.foregroundService}
              aiServerAvailable={state.aiServerAvailable}
              onLanguageChange={handleLanguageChange}
              onCaptureModeChange={handleCaptureModeChange}
              onStartSpeech={(continuous) => void controller.startSpeechCapture(continuous)}
              onStopSpeech={() => void controller.stopSpeechCapture()}
              onToggleSmartMaster={() => dispatch(toggleSmartMaster(undefined))}
              onUpdateSmartOption={(key, value) =>
                dispatch(updateSmartOption({ key, value }))
              }
              onToggleForeground={handleForegroundToggle}
              onSendTestPhrase={(text) => void controller.processAndSendTranscript(text)}
              onClearEntries={() => dispatch(clearEntries())}
            />
          ) : (
            <DirectMicWorkspace
              isStreamingMic={state.isStreamingMic}
              isMuted={state.isMuted}
              micGain={state.micGain}
              audioLevel={state.audioLevel}
              packetsSent={state.packetsSent}
              bytesSent={state.bytesSent}
              foregroundService={state.foregroundService}
              pcStatus={state.pcStatus}
              onStartStream={() => void controller.startDirectMicStream()}
              onStopStream={() => void controller.stopDirectMicStream()}
              onToggleMute={() => dispatch(setMuted(!state.isMuted))}
              onGainChange={(gain) => dispatch(setMicGain(gain))}
              onToggleForeground={handleForegroundToggle}
            />
          )
        ) : (
          <PcSetupGuide
            wsUrl={state.wsUrl}
            onWsUrlChange={(url) => dispatch(setWsUrl(url))}
            onReconnect={() => controller.connect()}
            connectionStatus={state.connectionStatus}
            pcStatus={state.pcStatus}
            onSetupWireless={() => controller.setupWireless()}
            isNative={isAndroidNative()}
          />
        )}
      </main>

      {notice && (
        <div className="vt-toast-host">
          <div
            role="status"
            className={`vt-toast pointer-events-auto flex w-full max-w-md items-start gap-2.5 border-l-2 px-3 py-2.5 text-[12px] leading-snug ${NOTICE_TONE[notice.level]}`}
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">{notice.message}</span>
            <button
              type="button"
              aria-label="Dismiss notice"
              onClick={() => setNotice(null)}
              className="-m-1 grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg opacity-70 transition-opacity hover:bg-white/10 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <MobileBottomNav
        activeTab={state.activeTab}
        onSelectTab={(tab) => dispatch(setActiveTab(tab))}
      />
    </div>
  );
}
