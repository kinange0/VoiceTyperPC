import { useCallback, useEffect, useRef } from 'react';
import { Network } from '@capacitor/network';
import { useAppDispatch, useAppSelector } from '../store';
import {
  addTranscriptEntry,
  recordPacketSent,
  setAiServerAvailable,
  setAudioLevel,
  setConnectionStatus,
  setForegroundRuntime,
  setInterimTranscript,
  setListening,
  setStreamingMic,
  updatePcStatus,
} from '../store/voiceSlice';
import {
  base64ToUint8Array,
  getNativeVoiceBridge,
  isAndroidNative,
} from '../native/voiceBridge';
import {
  applyLocalSmartClean,
  type SmartCleanResult,
  type VoiceCommandType,
} from '../utils/voiceCommands';
import {
  applyPcm16GainInPlace,
  calculateAudioLevelPercent,
  downsampleFloat32ToInt16Pcm,
  parseInboundEnvelope,
  serializeEnvelope,
  type BridgeMode,
  type LanguageCode,
} from '../utils/wsProtocol';

/** Give up the fast retry loop after ~3 minutes; network/resume re-arms it. */
const MAX_RECONNECT_ATTEMPTS = 10;

function getDeviceLabel(): string {
  if (!isAndroidNative()) return 'web-preview';
  const parts = navigator.userAgent.split(';');
  const androidIndex = parts.findIndex((part) => /Android/i.test(part));
  const candidate = parts[androidIndex + 1]
    ?.replace(/\s*Build\/.*$/i, '')
    .replace(/\)$/, '')
    .trim();
  if (!candidate || /^wv$/i.test(candidate)) return 'android-phone';
  return `android-${candidate.replace(/\s+/g, '-').toLowerCase()}`;
}

interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

export interface BridgeNotice {
  level: 'info' | 'warning' | 'error';
  message: string;
}

export function useVoiceBridgeController(
  onNotice: (notice: BridgeNotice) => void
) {
  const dispatch = useAppDispatch();
  const state = useAppSelector((s) => s.voice);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const heartbeatTimerRef = useRef<number | null>(null);
  const lastPingAtRef = useRef<number | null>(null);
  const manualDisconnectRef = useRef(false);
  const connectRef = useRef<
    ((url?: string, isAutoRetry?: boolean) => void) | null
  >(null);
  const reconnectAttemptRef = useRef(0);
  const autoConnectRef = useRef(false);
  const connectTimeoutRef = useRef<number | null>(null);
  const lastInboundAtRef = useRef(0);
  const networkConnectedRef = useRef(
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const networkTypeRef = useRef('unknown');

  const browserRecRef = useRef<BrowserSpeechRecognition | null>(null);
  const continuousWantedRef = useRef(false);
  const speechGenerationRef = useRef(0);
  const lastSpeechEventAtRef = useRef(0);
  const lastNoMatchAtRef = useRef(0);
  const continuousWatchdogRef = useRef<number | null>(null);

  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { aiAvailable?: boolean } | null) => {
        if (data && typeof data.aiAvailable === 'boolean') {
          dispatch(setAiServerAvailable(data.aiAvailable));
        }
      })
      .catch(() => {
        dispatch(setAiServerAvailable(false));
      });
  }, [dispatch]);

  const clearContinuousWatchdog = useCallback(() => {
    if (continuousWatchdogRef.current !== null) {
      window.clearInterval(continuousWatchdogRef.current);
      continuousWatchdogRef.current = null;
    }
  }, []);

  const clearTimers = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (heartbeatTimerRef.current !== null) {
      window.clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
    if (connectTimeoutRef.current !== null) {
      window.clearTimeout(connectTimeoutRef.current);
      connectTimeoutRef.current = null;
    }
  }, []);

  const sendJson = useCallback(
    (payload: Parameters<typeof serializeEnvelope>[0]): boolean => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        return false;
      }
      const raw = serializeEnvelope(payload);
      ws.send(raw);
      dispatch(recordPacketSent({ bytes: new TextEncoder().encode(raw).length }));
      return true;
    },
    [dispatch]
  );

  const sendBinaryPcm = useCallback(
    (bytes: Uint8Array<ArrayBuffer>): boolean => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN || bytes.byteLength === 0) {
        return false;
      }
      ws.send(bytes);
      dispatch(recordPacketSent({ bytes: bytes.byteLength }));
      return true;
    },
    [dispatch]
  );

  const processAndSendTranscript = useCallback(
    async (rawText: string, languageOverride?: LanguageCode) => {
      const trimmed = rawText.trim();
      if (!trimmed) return;

      const current = stateRef.current;
      const language = languageOverride ?? current.language;
      let result: SmartCleanResult;

      if (!current.smartToggle.enabled) {
        result = {
          cleanedText: trimmed,
          command: null,
          usedAi: false,
        };
      } else {
        const options = {
          language,
          autoPunctuation: current.smartToggle.autoPunctuation,
          slangClean: current.smartToggle.slangClean,
          voiceCommands: current.smartToggle.voiceCommands,
        };

        try {
          if (current.aiServerAvailable && !isAndroidNative()) {
            const abortCtrl = new AbortController();
            const timer = window.setTimeout(() => abortCtrl.abort(), 1800);
            try {
              const resp = await fetch('/api/smart-clean', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: abortCtrl.signal,
                body: JSON.stringify({
                  text: trimmed,
                  ...options,
                }),
              });
              if (resp.ok) {
                result = (await resp.json()) as SmartCleanResult;
              } else {
                result = applyLocalSmartClean(trimmed, options, 'Local rules fallback');
              }
            } finally {
              window.clearTimeout(timer);
            }
          } else {
            result = applyLocalSmartClean(trimmed, options);
          }
        } catch {
          result = applyLocalSmartClean(trimmed, options, 'Offline local rules');
        }
      }

      let sent = false;
      if (result.cleanedText) {
        sent = sendJson({
          type: 'text',
          text: result.cleanedText,
          language,
          final: true,
          timestamp: Date.now(),
        });
      }

      if (result.command) {
        const cmdSent = sendJson({
          type: 'command',
          command: result.command as VoiceCommandType,
          timestamp: Date.now(),
        });
        sent = sent || cmdSent;
      }

      dispatch(
        addTranscriptEntry({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          rawText: trimmed,
          finalText: result.cleanedText,
          command: result.command,
          language,
          usedAi: result.usedAi,
          deliveryStatus: sent
            ? 'sent'
            : current.connectionStatus === 'connected'
              ? 'queued'
              : 'local',
          timestamp: Date.now(),
        })
      );
    },
    [dispatch, sendJson]
  );

  const connect = useCallback(
    (overrideUrl?: string, isAutoRetry = false) => {
      const targetUrl = (overrideUrl ?? stateRef.current.wsUrl).trim();
      if (!targetUrl) return;

      if (!isAutoRetry) reconnectAttemptRef.current = 0;
      autoConnectRef.current = isAutoRetry;
      manualDisconnectRef.current = false;
      clearTimers();

      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore close errors
        }
        wsRef.current = null;
      }

      dispatch(setConnectionStatus({ status: 'connecting', error: null }));

      try {
        const ws = new WebSocket(targetUrl);
        ws.binaryType = 'arraybuffer';
        wsRef.current = ws;

        const scheduleReconnect = () => {
          if (manualDisconnectRef.current) return;

          if (!networkConnectedRef.current) {
            // Do not burn battery retrying while the phone has no network.
            // The Network listener re-arms this the moment Wi-Fi returns.
            dispatch(
              setConnectionStatus({
                status: 'disconnected',
                error: 'No Wi-Fi/network — will reconnect automatically when it returns.',
              })
            );
            return;
          }

          if (reconnectAttemptRef.current >= MAX_RECONNECT_ATTEMPTS) {
            dispatch(
              setConnectionStatus({
                status: 'error',
                error: 'PC bridge still offline. Check the PC, then tap Reconnect.',
              })
            );
            return;
          }
          if (reconnectTimerRef.current !== null) return;

          reconnectAttemptRef.current += 1;
          const baseDelay = Math.min(
            30000,
            1000 * 2 ** (reconnectAttemptRef.current - 1)
          );
          // Jitter avoids a thundering herd when several devices wake together.
          const delay = Math.round(baseDelay * (0.85 + Math.random() * 0.3));
          console.info(
            `[WS] reconnect ${reconnectAttemptRef.current}/${MAX_RECONNECT_ATTEMPTS} ` +
              `in ${delay}ms (network=${networkTypeRef.current})`
          );
          reconnectTimerRef.current = window.setTimeout(() => {
            reconnectTimerRef.current = null;
            connectRef.current?.(undefined, true);
          }, delay);
        };

        // A half-open Wi-Fi handoff can leave the socket stuck in CONNECTING.
        // Close it after 12s so onclose can start the backoff loop.
        connectTimeoutRef.current = window.setTimeout(() => {
          if (wsRef.current !== ws || ws.readyState === WebSocket.OPEN) return;
          try {
            ws.close();
          } catch {
            wsRef.current = null;
            scheduleReconnect();
          }
        }, 12000);

        ws.onopen = () => {
          if (connectTimeoutRef.current !== null) {
            window.clearTimeout(connectTimeoutRef.current);
            connectTimeoutRef.current = null;
          }
          lastInboundAtRef.current = Date.now();
          reconnectAttemptRef.current = 0;
          dispatch(setConnectionStatus({ status: 'connected', error: null }));
          sendJson({
            type: 'hello',
            device: getDeviceLabel(),
            mode: stateRef.current.activeMode,
            language: stateRef.current.language,
            timestamp: Date.now(),
          });
          // Auto-reconnects update the compact status pill only. A toast on
          // every Wi-Fi hand-off would make the whole screen feel busy.
          if (!autoConnectRef.current) {
            onNotice({
              level: 'info',
              message: `Connected to Windows PC bridge at ${targetUrl}`,
            });
          }

          heartbeatTimerRef.current = window.setInterval(() => {
            if (ws.readyState !== WebSocket.OPEN) return;
            // A Wi-Fi handoff often leaves the TCP socket open but dead.
            // If no frame (including pong) arrived for 30s, force a reconnect.
            if (Date.now() - lastInboundAtRef.current > 30000) {
              try {
                ws.close();
              } catch {
                // onclose will schedule the retry.
              }
              return;
            }
            lastPingAtRef.current = performance.now();
            ws.send(serializeEnvelope({ type: 'ping', timestamp: Date.now() }));
          }, 8000);
        };

        ws.onmessage = (event) => {
          lastInboundAtRef.current = Date.now();
          if (typeof event.data !== 'string') return;
          const msg = parseInboundEnvelope(event.data);
          if (!msg) return;

          if (msg.type === 'pong' && lastPingAtRef.current !== null) {
            const rtt = Math.round(performance.now() - lastPingAtRef.current);
            dispatch(recordPacketSent({ bytes: 0, latencyMs: rtt }));
          } else if (msg.type === 'pc_status') {
            const previous = stateRef.current.pcStatus;
            const nextWirelessState =
              msg.wirelessState ?? (msg.wirelessReady ? 'ready' : previous.wirelessState);
            dispatch(
              updatePcStatus({
                vbCableDevice: msg.vbCableDevice ?? null,
                activeTarget: msg.activeTarget ?? null,
                wirelessState: nextWirelessState,
                wirelessEndpoint: msg.wirelessEndpoint ?? null,
                wirelessMessage: msg.wirelessMessage ?? null,
                lastAckAt: Date.now(),
              })
            );
            if (nextWirelessState === 'ready' && previous.wirelessState === 'pending') {
              onNotice({
                level: 'info',
                message:
                  msg.wirelessMessage ??
                  'Wireless ready. You can unplug the USB cable.',
              });
            } else if (nextWirelessState === 'error' && previous.wirelessState === 'pending') {
              onNotice({
                level: 'error',
                message: msg.wirelessMessage ?? 'Wireless setup failed. Keep USB connected and retry.',
              });
            }
          } else if (msg.type === 'ack') {
            const wirelessState = msg.wirelessState ?? (msg.ok ? 'pending' : 'error');
            dispatch(
              updatePcStatus({
                lastAckAt: Date.now(),
                ...(msg.command === 'setup_wireless'
                  ? {
                      wirelessState,
                      wirelessEndpoint: msg.wirelessEndpoint ?? null,
                      wirelessMessage: msg.message ?? null,
                    }
                  : {}),
              })
            );
            if (msg.command === 'setup_wireless' && wirelessState === 'error') {
              onNotice({
                level: 'error',
                message: msg.message ?? 'Wireless setup failed. Keep USB connected and retry.',
              });
            }
          }
        };

        ws.onerror = () => {
          if (wsRef.current !== ws) return;
          dispatch(
            setConnectionStatus({
              status: networkConnectedRef.current ? 'connecting' : 'disconnected',
              error: networkConnectedRef.current
                ? 'PC bridge unreachable on port 8765 — retrying…'
                : 'No Wi-Fi/network — waiting for it to return…',
            })
          );
        };

        ws.onclose = () => {
          // A newer socket (manual connect or retry) already replaced this one.
          if (wsRef.current !== ws) return;

          clearTimers();
          wsRef.current = null;

          if (manualDisconnectRef.current) {
            dispatch(setConnectionStatus({ status: 'disconnected', error: null }));
            return;
          }

          dispatch(
            setConnectionStatus({
              status: networkConnectedRef.current ? 'connecting' : 'disconnected',
              error: networkConnectedRef.current
                ? 'PC bridge offline — retrying automatically…'
                : 'No Wi-Fi/network — will reconnect automatically when it returns.',
            })
          );
          scheduleReconnect();
        };
      } catch {
        dispatch(
          setConnectionStatus({
            status: 'error',
            error: 'Invalid WebSocket address. Use ws://localhost:8765.',
          })
        );
      }
    },
    [clearTimers, dispatch, onNotice, sendJson]
  );

  connectRef.current = connect;

  // The phone should find the PC on its own: try at startup and keep retrying
  // until the user explicitly disconnects.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!manualDisconnectRef.current && wsRef.current === null) {
        connectRef.current?.();
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, []);

  // Wi-Fi handoffs leave a dead socket behind. Watch the OS network state so
  // the app reconnects immediately when Wi-Fi returns (instead of burning
  // battery on a fast retry loop while there is no network at all).
  useEffect(() => {
    let disposed = false;
    let removeNetworkListener: (() => Promise<void>) | null = null;
    let offlineProbeTimer: number | null = null;

    const stopOfflineProbe = () => {
      if (offlineProbeTimer !== null) {
        window.clearInterval(offlineProbeTimer);
        offlineProbeTimer = null;
      }
    };

    // Android sometimes reports the final Network callback before Wi-Fi is
    // validated, so the plugin can stay at connected=false with no further
    // event. Poll while offline so the app still recovers on its own.
    const startOfflineProbe = () => {
      if (offlineProbeTimer !== null || disposed) return;
      offlineProbeTimer = window.setInterval(() => {
        if (disposed || manualDisconnectRef.current) {
          stopOfflineProbe();
          return;
        }
        void Network.getStatus()
          .then((status) => {
            if (disposed || !status.connected) return;
            stopOfflineProbe();
            networkConnectedRef.current = true;
            networkTypeRef.current = status.connectionType;
            reconnectAttemptRef.current = 0;
            connectRef.current?.();
          })
          .catch(() => {
            // Keep polling; the bridge call can fail during a handoff.
          });
      }, 4000);
    };

    const reconnectNow = () => {
      if (disposed || manualDisconnectRef.current) return;
      const ws = wsRef.current;
      if (ws) {
        try {
          // Force a fresh socket: the old one may be bound to the network
          // that just disappeared and can stay "OPEN" while dropping frames.
          ws.close();
        } catch {
          wsRef.current = null;
        }
      }
      reconnectAttemptRef.current = 0;
      connectRef.current?.();
    };

    const applyNetwork = (
      connected: boolean,
      type: string,
      allowReconnect: boolean
    ) => {
      const wasConnected = networkConnectedRef.current;
      const previousType = networkTypeRef.current;
      networkConnectedRef.current = connected;
      networkTypeRef.current = type;

      if (!connected) {
        // Close the zombie socket now. Waiting for the 30s heartbeat timeout
        // would leave the UI showing "connected" long after Wi-Fi is gone.
        const ws = wsRef.current;
        if (ws) {
          try {
            ws.close();
          } catch {
            wsRef.current = null;
          }
        }
        if (reconnectTimerRef.current !== null) {
          window.clearTimeout(reconnectTimerRef.current);
          reconnectTimerRef.current = null;
        }
        dispatch(
          setConnectionStatus({
            status: 'disconnected',
            error: 'No Wi-Fi/network — will reconnect automatically when it returns.',
          })
        );
        startOfflineProbe();
        return;
      }

      stopOfflineProbe();

      if (!allowReconnect) return;

      // Android emits capabilities events (signal, link properties) several
      // times a minute even when the network did not change. Only force a
      // fresh socket on a real offline->online transition or transport change.
      if (wasConnected && previousType === type) return;

      // Network is back: cancel any pending retry and reconnect immediately.
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      reconnectAttemptRef.current = 0;
      reconnectNow();
    };

    const handleOnline = () => applyNetwork(true, 'unknown', true);
    const handleOffline = () => applyNetwork(false, 'none', false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    if (isAndroidNative()) {
      void (async () => {
        try {
          const handle = await Network.addListener(
            'networkStatusChange',
            (status) => {
              applyNetwork(status.connected, status.connectionType, true);
            }
          );
          if (disposed) {
            void handle.remove();
          } else {
            removeNetworkListener = handle.remove;
          }
          const status = await Network.getStatus();
          // Initial status must not race the normal startup connect.
          if (!disposed) {
            applyNetwork(status.connected, status.connectionType, false);
          }
        } catch {
          // navigator online/offline events remain as a fallback.
        }
      })();
    }

    return () => {
      disposed = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      stopOfflineProbe();
      if (removeNetworkListener) void removeNetworkListener();
    };
  }, [dispatch]);

  // Returning to the app should not wait for the 30s backoff timer.
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState !== 'visible' || manualDisconnectRef.current) {
        return;
      }
      const ws = wsRef.current;
      if (ws?.readyState === WebSocket.OPEN) {
        // Probe immediately after a screen-off/on cycle. The heartbeat
        // timeout forces a reconnect if the pong never arrives.
        lastPingAtRef.current = performance.now();
        try {
          ws.send(serializeEnvelope({ type: 'ping', timestamp: Date.now() }));
        } catch {
          // onclose will schedule a retry.
        }
        return;
      }
      if (!ws || ws.readyState === WebSocket.CLOSED) {
        connectRef.current?.();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  const disconnect = useCallback(() => {
    manualDisconnectRef.current = true;
    clearTimers();
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    dispatch(setConnectionStatus({ status: 'disconnected', error: null }));
  }, [clearTimers, dispatch]);

  const startForegroundPersistence = useCallback(
    async (mode: BridgeMode) => {
      if (!stateRef.current.foregroundService.enabled) return;

      if (isAndroidNative()) {
        try {
          const bridge = getNativeVoiceBridge();
          await bridge.requestAudioPermissions();
          const res = await bridge.startForegroundService({
            title:
              mode === 'mic'
                ? 'VoiceTyperPC · Direct Mic Active'
                : 'VoiceTyperPC · Typer Bridge Active',
            mode,
          });
          dispatch(
            setForegroundRuntime({
              active: res.active,
              wakeLockActive: res.active,
              startedAt: Date.now(),
            })
          );
          return;
        } catch {
          onNotice({
            level: 'warning',
            message: 'Android foreground notification could not start; continuing active session.',
          });
        }
      }

      if ('wakeLock' in navigator && navigator.wakeLock) {
        try {
          wakeLockRef.current = await navigator.wakeLock.request('screen');
          dispatch(
            setForegroundRuntime({
              active: true,
              wakeLockActive: true,
              startedAt: Date.now(),
            })
          );
          return;
        } catch {
          // Ignore wakeLock denial in non-HTTPS or headless environments
        }
      }

      dispatch(
        setForegroundRuntime({
          active: true,
          wakeLockActive: false,
          startedAt: Date.now(),
        })
      );
    },
    [dispatch, onNotice]
  );

  const stopForegroundPersistence = useCallback(async () => {
    if (isAndroidNative()) {
      try {
        await getNativeVoiceBridge().stopForegroundService();
      } catch {
        // ignore
      }
    }
    if (wakeLockRef.current) {
      try {
        await wakeLockRef.current.release();
      } catch {
        // ignore
      }
      wakeLockRef.current = null;
    }
    dispatch(setForegroundRuntime({ active: false, wakeLockActive: false, startedAt: null }));
  }, [dispatch]);

  const stopSpeechCapture = useCallback(async () => {
    continuousWantedRef.current = false;
    speechGenerationRef.current += 1;
    clearContinuousWatchdog();
    dispatch(setListening(false));

    if (isAndroidNative()) {
      // Leave the interim line alone: stopListening() is followed by a final
      // result within ~2 s, and clearing now would make the words flash away.
      try {
        await getNativeVoiceBridge().stopSpeechRecognizer();
      } catch {
        // ignore
      }
      return;
    }

    if (browserRecRef.current) {
      try {
        browserRecRef.current.onend = null;
        browserRecRef.current.stop();
      } catch {
        // ignore
      }
      browserRecRef.current = null;
    }
  }, [clearContinuousWatchdog, dispatch]);

  const startSpeechCapture = useCallback(
    async (continuous: boolean) => {
      continuousWantedRef.current = continuous;
      const generation = ++speechGenerationRef.current;
      const language = stateRef.current.language;
      clearContinuousWatchdog();

      if (stateRef.current.foregroundService.enabled) {
        await startForegroundPersistence('typer');
      }

      if (isAndroidNative()) {
        try {
          const bridge = getNativeVoiceBridge();
          const perms = await bridge.requestAudioPermissions();
          if (!perms.recordAudio) {
            onNotice({
              level: 'error',
              message: 'Microphone permission denied on Pixel 7a.',
            });
            return;
          }
          // The control was released while the permission prompt was open.
          if (generation !== speechGenerationRef.current) return;

          dispatch(setInterimTranscript(''));
          dispatch(setListening(true));

          // The native recognizer stays open for the whole hold (10s silence
          // budget) so pauses mid-sentence don't cut the user off. It does NOT
          // auto-restart after a result in PTT mode — that only happens in
          // Hands-Free. stopSpeechRecognizer() ends the run on release.
          await bridge.startSpeechRecognizer({ language, continuous });

          if (generation !== speechGenerationRef.current) {
            dispatch(setListening(false));
            try {
              await bridge.stopSpeechRecognizer();
            } catch {
              // ignore
            }
            return;
          }

          lastSpeechEventAtRef.current = Date.now();
          if (continuous) {
            continuousWatchdogRef.current = window.setInterval(() => {
              if (!continuousWantedRef.current) return;
              // Timers are throttled or frozen while the app is backgrounded.
              if (document.visibilityState !== 'visible') {
                lastSpeechEventAtRef.current = Date.now();
                return;
              }
              if (Date.now() - lastSpeechEventAtRef.current > 20000) {
                void stopSpeechCapture();
                onNotice({
                  level: 'warning',
                  message:
                    'Hands-free paused because the speech service went idle. Tap Start to resume.',
                });
              }
            }, 5000);
          }
          return;
        } catch {
          dispatch(setListening(false));
          onNotice({
            level: 'error',
            message: 'Native SpeechRecognizer unavailable on this device.',
          });
          return;
        }
      }

      const w = window as unknown as {
        SpeechRecognition?: SpeechRecognitionCtor;
        webkitSpeechRecognition?: SpeechRecognitionCtor;
      };
      const SpeechCtor = w.SpeechRecognition || w.webkitSpeechRecognition;

      if (!SpeechCtor) {
        dispatch(setListening(false));
        onNotice({
          level: 'warning',
          message:
            'Browser preview lacks native Android SpeechRecognizer. Use the Quick Test Dictation bar below, or build the Pixel 7a APK.',
        });
        return;
      }

      try {
        const rec = new SpeechCtor();
        rec.lang = language;
        rec.continuous = continuous;
        rec.interimResults = true;

        rec.onresult = (event) => {
          let interim = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const res = event.results[i];
            const transcript = res[0]?.transcript ?? '';
            if (res.isFinal) {
              dispatch(setInterimTranscript(''));
              void processAndSendTranscript(transcript, language);
            } else {
              interim += transcript;
            }
          }
          if (interim) {
            dispatch(setInterimTranscript(interim.trim()));
          }
        };

        rec.onerror = (ev) => {
          if (ev.error === 'no-speech' && continuousWantedRef.current) {
            return;
          }
          onNotice({
            level: 'warning',
            message: `Speech recognition notice: ${ev.error}`,
          });
          dispatch(setListening(false));
        };

        rec.onend = () => {
          if (continuousWantedRef.current && stateRef.current.activeMode === 'typer') {
            try {
              rec.start();
              return;
            } catch {
              // ignore restart race
            }
          }
          dispatch(setListening(false));
          dispatch(setInterimTranscript(''));
        };

        browserRecRef.current = rec;
        rec.start();
        if (generation !== speechGenerationRef.current) {
          rec.onend = null;
          rec.stop();
          browserRecRef.current = null;
          return;
        }
        dispatch(setListening(true));
      } catch {
        dispatch(setListening(false));
        onNotice({
          level: 'warning',
          message: 'Could not start browser speech input. Use the test bar below or run APK on Pixel 7a.',
        });
      }
    },
    [dispatch, onNotice, processAndSendTranscript, startForegroundPersistence, stopSpeechCapture]
  );

  const stopDirectMicStream = useCallback(async () => {
    dispatch(setStreamingMic(false));
    dispatch(setAudioLevel(0));

    if (isAndroidNative()) {
      try {
        await getNativeVoiceBridge().stopDirectMic();
      } catch {
        // ignore
      }
      return;
    }

    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (audioCtxRef.current) {
      try {
        await audioCtxRef.current.close();
      } catch {
        // ignore
      }
      audioCtxRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
  }, [dispatch]);

  const startDirectMicStream = useCallback(async () => {
    if (stateRef.current.foregroundService.enabled) {
      await startForegroundPersistence('mic');
    }

    sendJson({ type: 'mode', mode: 'mic', timestamp: Date.now() });

    if (isAndroidNative()) {
      try {
        const bridge = getNativeVoiceBridge();
        const perms = await bridge.requestAudioPermissions();
        if (!perms.recordAudio) {
          onNotice({
            level: 'error',
            message: 'Microphone permission denied on Pixel 7a.',
          });
          return;
        }
        await bridge.startDirectMic({ sampleRate: 16000 });
        dispatch(setStreamingMic(true));
        return;
      } catch {
        dispatch(setStreamingMic(false));
        onNotice({
          level: 'error',
          message: 'Failed to start Android AudioRecord PCM stream.',
        });
        return;
      }
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      onNotice({
        level: 'warning',
        message: 'Browser microphone capture API is unavailable in this environment.',
      });
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(2048, 1, 1);

      processor.onaudioprocess = (ev) => {
        if (!stateRef.current.isStreamingMic) return;
        const inputData = ev.inputBuffer.getChannelData(0);
        if (stateRef.current.isMuted) {
          dispatch(setAudioLevel(0));
          return;
        }
        const level = calculateAudioLevelPercent(inputData);
        dispatch(setAudioLevel(level));

        const pcm16 = downsampleFloat32ToInt16Pcm(
          inputData,
          ctx.sampleRate,
          16000,
          stateRef.current.micGain
        );
        sendBinaryPcm(new Uint8Array(pcm16.buffer));
      };

      source.connect(processor);
      processor.connect(ctx.destination);

      mediaStreamRef.current = stream;
      audioCtxRef.current = ctx;
      processorRef.current = processor;
      dispatch(setStreamingMic(true));
    } catch {
      dispatch(setStreamingMic(false));
      onNotice({
        level: 'warning',
        message: 'Microphone device blocked or missing in browser preview. Works natively on Pixel 7a APK.',
      });
    }
  }, [dispatch, onNotice, sendBinaryPcm, sendJson, startForegroundPersistence]);

  useEffect(() => {
    if (!isAndroidNative()) return;

    const bridge = getNativeVoiceBridge();
    const listeners: Array<{ remove: () => Promise<void> }> = [];

    const setup = async () => {
      listeners.push(
        await bridge.addListener('speechPartial', ({ text }) => {
          lastSpeechEventAtRef.current = Date.now();
          dispatch(setInterimTranscript(text));
        })
      );
      listeners.push(
        await bridge.addListener('speechResult', ({ text }) => {
          lastSpeechEventAtRef.current = Date.now();
          dispatch(setInterimTranscript(''));
          void processAndSendTranscript(text);
        })
      );
      listeners.push(
        await bridge.addListener('speechRms', ({ level }) => {
          lastSpeechEventAtRef.current = Date.now();
          dispatch(setAudioLevel(level));
        })
      );
      listeners.push(
        await bridge.addListener('speechError', ({ message }) => {
          lastSpeechEventAtRef.current = Date.now();
          dispatch(setInterimTranscript(''));
          const now = Date.now();
          const isNoMatch = /no match|no words matched|no speech detected/i.test(message);
          if (isNoMatch) {
            if (now - lastNoMatchAtRef.current < 8000) return;
            lastNoMatchAtRef.current = now;
          }
          // Soft recognition failures are handled by the native layer, which
          // restarts the recognizer automatically. Hard errors also should NOT
          // auto-stop PTT — only the user releasing the circle ends a run.
          // Hands-Free likewise is never auto-stopped here; the 20s watchdog
          // handles idle timeouts separately and only when continuous mode is on.
          onNotice({ level: 'warning', message });
        })
      );
      listeners.push(
        await bridge.addListener('pcmChunk', ({ base64Pcm, level }) => {
          if (stateRef.current.isMuted) {
            dispatch(setAudioLevel(0));
            return;
          }
          dispatch(setAudioLevel(level));
          const bytes = base64ToUint8Array(base64Pcm);
          // AudioRecord bypasses the Web Audio gain stage used by the browser
          // preview, so apply the UI pre-amp to the native PCM here.
          applyPcm16GainInPlace(bytes, stateRef.current.micGain);
          sendBinaryPcm(bytes);
        })
      );
    };

    void setup();

    return () => {
      listeners.forEach((l) => {
        void l.remove();
      });
    };
  }, [dispatch, onNotice, processAndSendTranscript, sendBinaryPcm]);

  useEffect(() => {
    return () => {
      clearTimers();
      void stopSpeechCapture();
      void stopDirectMicStream();
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, [clearTimers, stopDirectMicStream, stopSpeechCapture]);

  const notifyModeChange = useCallback(
    (mode: BridgeMode) => {
      void stopSpeechCapture();
      void stopDirectMicStream();
      sendJson({ type: 'mode', mode, timestamp: Date.now() });
    },
    [sendJson, stopDirectMicStream, stopSpeechCapture]
  );

  const setupWireless = useCallback(() => {
    if (stateRef.current.connectionStatus !== 'connected') {
      onNotice({
        level: 'warning',
        message: 'Connect the phone by USB first, then tap Set up wireless.',
      });
      return false;
    }
    const sent = sendJson({ type: 'setup_wireless', timestamp: Date.now() });
    if (!sent) {
      onNotice({
        level: 'error',
        message: 'Could not reach the PC bridge. Keep USB connected and retry.',
      });
      return false;
    }
    dispatch(
      updatePcStatus({
        wirelessState: 'pending',
        wirelessMessage: 'Switching ADB to Wi-Fi. Keep the USB cable connected...',
      })
    );
    onNotice({
      level: 'info',
      message: 'Switching to Wi-Fi. Keep the USB cable connected until it is ready.',
    });
    return true;
  }, [dispatch, onNotice, sendJson]);

  return {
    connect,
    disconnect,
    setupWireless,
    startSpeechCapture,
    stopSpeechCapture,
    startDirectMicStream,
    stopDirectMicStream,
    startForegroundPersistence,
    stopForegroundPersistence,
    processAndSendTranscript,
    notifyModeChange,
    sendJson,
  };
}
