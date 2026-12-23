import type { VoiceCommandType } from './voiceCommands';

export type BridgeMode = 'typer' | 'mic';
export type LanguageCode = 'sw-TZ' | 'sw-KE' | 'en-US';
export type WirelessSetupState = 'idle' | 'pending' | 'saved' | 'ready' | 'error';

export interface HelloEnvelope {
  type: 'hello';
  device: string;
  mode: BridgeMode;
  language: LanguageCode;
  timestamp: number;
}

export interface TextEnvelope {
  type: 'text';
  text: string;
  language: LanguageCode;
  final: boolean;
  timestamp: number;
}

export interface CommandEnvelope {
  type: 'command';
  command: VoiceCommandType;
  timestamp: number;
}

export interface ModeEnvelope {
  type: 'mode';
  mode: BridgeMode;
  timestamp: number;
}

export interface PingEnvelope {
  type: 'ping';
  timestamp: number;
}

/** One-tap USB -> Wi-Fi bridge setup. Handled over the existing 8765 socket. */
export interface WirelessSetupEnvelope {
  type: 'setup_wireless';
  timestamp: number;
}

export type OutboundEnvelope =
  | HelloEnvelope
  | TextEnvelope
  | CommandEnvelope
  | ModeEnvelope
  | PingEnvelope
  | WirelessSetupEnvelope;

export interface InboundAckEnvelope {
  type: 'ack' | 'pong' | 'pc_status';
  timestamp?: number;
  receivedBytes?: number;
  vbCableDevice?: string | null;
  activeTarget?: string | null;
  command?: string;
  ok?: boolean;
  message?: string | null;
  wirelessReady?: boolean;
  wirelessEndpoint?: string | null;
  wirelessState?: WirelessSetupState;
  wirelessMessage?: string | null;
}

export function serializeEnvelope(envelope: OutboundEnvelope): string {
  return JSON.stringify(envelope);
}

export function parseInboundEnvelope(raw: string): InboundAckEnvelope | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'type' in parsed &&
      typeof (parsed as { type: unknown }).type === 'string'
    ) {
      return parsed as InboundAckEnvelope;
    }
    return null;
  } catch {
    return null;
  }
}

export function downsampleFloat32ToInt16Pcm(
  input: Float32Array,
  inputSampleRate: number,
  targetSampleRate = 16000,
  gain = 1.0
): Int16Array<ArrayBuffer> {
  if (input.length === 0) {
    return new Int16Array(new ArrayBuffer(0));
  }

  const ratio = inputSampleRate > targetSampleRate ? inputSampleRate / targetSampleRate : 1;
  const outputLength = Math.max(1, Math.floor(input.length / ratio));
  const pcm = new Int16Array(new ArrayBuffer(outputLength * 2));

  for (let i = 0; i < outputLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += input[j];
      count++;
    }
    const sample = (count > 0 ? sum / count : input[start]) * gain;
    const clamped = Math.max(-1, Math.min(1, sample));
    pcm[i] = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
  }

  return pcm;
}

/**
 * Apply the Direct Mic pre-amp to 16-bit little-endian PCM in place.
 *
 * The native AudioRecord stream bypasses the Web Audio pipeline, so the gain
 * slider only works if the samples are scaled here before they are sent.
 */
export function applyPcm16GainInPlace(
  bytes: Uint8Array<ArrayBuffer>,
  gain: number
): void {
  if (!Number.isFinite(gain) || gain === 1 || bytes.byteLength < 2) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let offset = 0; offset + 1 < bytes.byteLength; offset += 2) {
    const sample = view.getInt16(offset, true);
    const boosted = Math.max(-32768, Math.min(32767, Math.round(sample * gain)));
    view.setInt16(offset, boosted, true);
  }
}

export function calculateAudioLevelPercent(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSquares = 0;
  for (let i = 0; i < samples.length; i++) {
    sumSquares += samples[i] * samples[i];
  }
  const rms = Math.sqrt(sumSquares / samples.length);
  const db = 20 * Math.log10(Math.max(rms, 1e-5));
  const normalized = ((db + 55) / 55) * 100;
  return Math.max(0, Math.min(100, Math.round(normalized)));
}

