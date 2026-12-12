import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { BridgeMode, LanguageCode } from '../utils/wsProtocol';

export interface VoiceBridgePlugin {
  requestAudioPermissions(): Promise<{ granted: boolean; recordAudio: boolean; notifications: boolean }>;
  startForegroundService(options: { title: string; mode: BridgeMode }): Promise<{ active: boolean }>;
  stopForegroundService(): Promise<{ active: boolean }>;
  startSpeechRecognizer(options: { language: LanguageCode; continuous: boolean }): Promise<void>;
  stopSpeechRecognizer(): Promise<void>;
  startDirectMic(options: { sampleRate: number }): Promise<void>;
  stopDirectMic(): Promise<void>;
  addListener(
    eventName: 'speechPartial',
    listenerFunc: (data: { text: string }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'speechResult',
    listenerFunc: (data: { text: string }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'speechError',
    listenerFunc: (data: { code: number; message: string }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'speechRms',
    listenerFunc: (data: { level: number }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'pcmChunk',
    listenerFunc: (data: { base64Pcm: string; level: number }) => void
  ): Promise<PluginListenerHandle>;
}

const NativeVoiceBridge = registerPlugin<VoiceBridgePlugin>('VoiceBridge');

export function isAndroidNative(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function getNativeVoiceBridge(): VoiceBridgePlugin {
  return NativeVoiceBridge;
}

export function base64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
