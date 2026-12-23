import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { VoiceCommandType } from '../utils/voiceCommands';
import type { BridgeMode, LanguageCode, WirelessSetupState } from '../utils/wsProtocol';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';
export type TyperCaptureMode = 'ptt' | 'continuous';
export type AppTab = 'bridge' | 'setup';

export interface TranscriptEntry {
  id: string;
  rawText: string;
  finalText: string;
  command: VoiceCommandType | null;
  language: LanguageCode;
  usedAi: boolean;
  deliveryStatus: 'sent' | 'queued' | 'local';
  timestamp: number;
}

export interface SmartToggleState {
  enabled: boolean;
  autoPunctuation: boolean;
  slangClean: boolean;
  voiceCommands: boolean;
}

export interface ForegroundServiceState {
  enabled: boolean;
  active: boolean;
  wakeLockActive: boolean;
  startedAt: number | null;
}

export interface PcCompanionStatus {
  vbCableDevice: string | null;
  activeTarget: string | null;
  lastAckAt: number | null;
  wirelessState: WirelessSetupState;
  wirelessEndpoint: string | null;
  wirelessMessage: string | null;
}

export interface VoiceState {
  connectionStatus: ConnectionStatus;
  connectionError: string | null;
  wsUrl: string;
  activeMode: BridgeMode;
  typerCaptureMode: TyperCaptureMode;
  isListening: boolean;
  isStreamingMic: boolean;
  isMuted: boolean;
  micGain: number;
  audioLevel: number;
  language: LanguageCode;
  smartToggle: SmartToggleState;
  foregroundService: ForegroundServiceState;
  interimTranscript: string;
  entries: TranscriptEntry[];
  packetsSent: number;
  bytesSent: number;
  lastLatencyMs: number | null;
  pcStatus: PcCompanionStatus;
  activeTab: AppTab;
  aiServerAvailable: boolean;
  theme: 'dark' | 'light';
}

export const initialVoiceState: VoiceState = {
  connectionStatus: 'disconnected',
  connectionError: null,
  wsUrl: 'ws://localhost:8765',
  activeMode: 'typer',
  typerCaptureMode: 'ptt',
  isListening: false,
  isStreamingMic: false,
  isMuted: false,
  micGain: 1.0,
  audioLevel: 0,
  language: 'sw-TZ',
  smartToggle: {
    enabled: true,
    autoPunctuation: true,
    slangClean: true,
    voiceCommands: true,
  },
  foregroundService: {
    enabled: true,
    active: false,
    wakeLockActive: false,
    startedAt: null,
  },
  interimTranscript: '',
  entries: [],
  packetsSent: 0,
  bytesSent: 0,
  lastLatencyMs: null,
  pcStatus: {
    vbCableDevice: null,
    activeTarget: null,
    lastAckAt: null,
    wirelessState: 'idle',
    wirelessEndpoint: null,
    wirelessMessage: null,
  },
  activeTab: 'bridge',
  aiServerAvailable: false,
  theme: 'dark',
};

export const voiceSlice = createSlice({
  name: 'voice',
  initialState: initialVoiceState,
  reducers: {
    setConnectionStatus(
      state,
      action: PayloadAction<{ status: ConnectionStatus; error?: string | null }>
    ) {
      state.connectionStatus = action.payload.status;
      state.connectionError = action.payload.error ?? null;
    },
    setWsUrl(state, action: PayloadAction<string>) {
      state.wsUrl = action.payload;
    },
    setActiveMode(state, action: PayloadAction<BridgeMode>) {
      state.activeMode = action.payload;
      state.isListening = false;
      state.isStreamingMic = false;
      state.interimTranscript = '';
      state.audioLevel = 0;
    },
    setTyperCaptureMode(state, action: PayloadAction<TyperCaptureMode>) {
      state.typerCaptureMode = action.payload;
      state.isListening = false;
      state.interimTranscript = '';
    },
    setListening(state, action: PayloadAction<boolean>) {
      state.isListening = action.payload;
      if (!action.payload) {
        state.interimTranscript = '';
        state.audioLevel = 0;
      }
    },
    setStreamingMic(state, action: PayloadAction<boolean>) {
      state.isStreamingMic = action.payload;
      if (!action.payload) {
        state.audioLevel = 0;
      }
    },
    setMuted(state, action: PayloadAction<boolean>) {
      state.isMuted = action.payload;
      if (action.payload) {
        state.audioLevel = 0;
      }
    },
    setMicGain(state, action: PayloadAction<number>) {
      state.micGain = Math.max(0.5, Math.min(2.5, Number(action.payload.toFixed(2))));
    },
    setAudioLevel(state, action: PayloadAction<number>) {
      state.audioLevel = Math.max(0, Math.min(100, Math.round(action.payload)));
    },
    setLanguage(state, action: PayloadAction<LanguageCode>) {
      state.language = action.payload;
    },
    toggleSmartMaster(state, action: PayloadAction<boolean | undefined>) {
      const next = action.payload ?? !state.smartToggle.enabled;
      state.smartToggle.enabled = next;
    },
    updateSmartOption(
      state,
      action: PayloadAction<{
        key: 'autoPunctuation' | 'slangClean' | 'voiceCommands';
        value: boolean;
      }>
    ) {
      state.smartToggle[action.payload.key] = action.payload.value;
    },
    setForegroundEnabled(state, action: PayloadAction<boolean>) {
      state.foregroundService.enabled = action.payload;
      if (!action.payload) {
        state.foregroundService.active = false;
        state.foregroundService.wakeLockActive = false;
        state.foregroundService.startedAt = null;
      }
    },
    setForegroundRuntime(
      state,
      action: PayloadAction<{ active: boolean; wakeLockActive?: boolean; startedAt?: number | null }>
    ) {
      state.foregroundService.active = action.payload.active;
      state.foregroundService.wakeLockActive =
        action.payload.wakeLockActive ?? action.payload.active;
      state.foregroundService.startedAt =
        action.payload.startedAt ?? (action.payload.active ? Date.now() : null);
    },
    setInterimTranscript(state, action: PayloadAction<string>) {
      state.interimTranscript = action.payload;
    },
    addTranscriptEntry(state, action: PayloadAction<TranscriptEntry>) {
      state.entries.unshift(action.payload);
      if (state.entries.length > 50) {
        state.entries = state.entries.slice(0, 50);
      }
    },
    clearEntries(state) {
      state.entries = [];
    },
    recordPacketSent(state, action: PayloadAction<{ bytes: number; latencyMs?: number | null }>) {
      state.packetsSent += 1;
      state.bytesSent += Math.max(0, action.payload.bytes);
      if (action.payload.latencyMs !== undefined) {
        state.lastLatencyMs = action.payload.latencyMs;
      }
    },
    updatePcStatus(state, action: PayloadAction<Partial<PcCompanionStatus>>) {
      state.pcStatus = {
        ...state.pcStatus,
        ...action.payload,
      };
    },
    setActiveTab(state, action: PayloadAction<AppTab>) {
      state.activeTab = action.payload;
    },
    setAiServerAvailable(state, action: PayloadAction<boolean>) {
      state.aiServerAvailable = action.payload;
    },
    setTheme(state, action: PayloadAction<'dark' | 'light'>) {
      state.theme = action.payload;
    },
  },
});

export const {
  setConnectionStatus,
  setWsUrl,
  setActiveMode,
  setTyperCaptureMode,
  setListening,
  setStreamingMic,
  setMuted,
  setMicGain,
  setAudioLevel,
  setLanguage,
  toggleSmartMaster,
  updateSmartOption,
  setForegroundEnabled,
  setForegroundRuntime,
  setInterimTranscript,
  addTranscriptEntry,
  clearEntries,
  recordPacketSent,
  updatePcStatus,
  setActiveTab,
  setAiServerAvailable,
  setTheme,
} = voiceSlice.actions;

export default voiceSlice.reducer;
