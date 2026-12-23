import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateAudioLevelPercent,
  downsampleFloat32ToInt16Pcm,
  parseInboundEnvelope,
  serializeEnvelope,
} from './wsProtocol';

test('serializeEnvelope preserves Swahili Unicode payloads cleanly', () => {
  const json = serializeEnvelope({
    type: 'text',
    text: "Ng'ombe na nyuki — habari ya jioni!",
    language: 'sw-TZ',
    final: true,
    timestamp: 1700000000000,
  });
  const parsed = JSON.parse(json) as { text: string; language: string };
  assert.equal(parsed.text, "Ng'ombe na nyuki — habari ya jioni!");
  assert.equal(parsed.language, 'sw-TZ');
});

test('parseInboundEnvelope rejects invalid JSON and accepts valid PC acks', () => {
  assert.equal(parseInboundEnvelope('not json'), null);
  assert.equal(parseInboundEnvelope('{}'), null);
  const ack = parseInboundEnvelope(
    JSON.stringify({ type: 'pc_status', vbCableDevice: 'CABLE Input (VB-Audio)', timestamp: 123 })
  );
  assert.equal(ack?.type, 'pc_status');
  assert.equal(ack?.vbCableDevice, 'CABLE Input (VB-Audio)');
});

test('serializeEnvelope carries the one-tap wireless setup request', () => {
  const json = serializeEnvelope({ type: 'setup_wireless', timestamp: 1700000000001 });
  const parsed = JSON.parse(json) as { type: string; timestamp: number };
  assert.equal(parsed.type, 'setup_wireless');
  assert.equal(parsed.timestamp, 1700000000001);
});

test('parseInboundEnvelope understands wireless setup status fields', () => {
  const ack = parseInboundEnvelope(
    JSON.stringify({
      type: 'ack',
      command: 'setup_wireless',
      ok: true,
      wirelessState: 'pending',
      message: 'Switching ADB to Wi-Fi.',
      timestamp: 123,
    })
  );
  assert.equal(ack?.command, 'setup_wireless');
  assert.equal(ack?.ok, true);
  assert.equal(ack?.wirelessState, 'pending');
});

test('downsampleFloat32ToInt16Pcm downsamples 48kHz to 16kHz and clamps gain', () => {
  const input = new Float32Array(480);
  input.fill(0.5);
  const pcm = downsampleFloat32ToInt16Pcm(input, 48000, 16000, 2.0);
  assert.equal(pcm.length, 160);
  assert.equal(pcm[0], 32767);
});

test('calculateAudioLevelPercent returns 0 for silence and >70 for strong signal', () => {
  const silent = new Float32Array(160);
  assert.equal(calculateAudioLevelPercent(silent), 0);

  const loud = new Float32Array(160);
  loud.fill(0.5);
  assert.ok(calculateAudioLevelPercent(loud) > 70);
});
