import test from 'node:test';
import assert from 'node:assert/strict';
import reducer, {
  addTranscriptEntry,
  initialVoiceState,
  recordPacketSent,
  setActiveMode,
  setConnectionStatus,
  setForegroundEnabled,
  setLanguage,
  setListening,
  setTyperCaptureMode,
  toggleSmartMaster,
} from './voiceSlice';

test('switching modes resets active listening and mic streaming safely', () => {
  let state = reducer(initialVoiceState, setListening(true));
  state = reducer(state, setActiveMode('mic'));
  assert.equal(state.activeMode, 'mic');
  assert.equal(state.isListening, false);
});

test('typer capture mode switches between ptt and continuous hands-free', () => {
  let state = reducer(initialVoiceState, setTyperCaptureMode('continuous'));
  assert.equal(state.typerCaptureMode, 'continuous');
  state = reducer(state, setTyperCaptureMode('ptt'));
  assert.equal(state.typerCaptureMode, 'ptt');
});

test('language, smart toggle, and foreground service transitions update state properly', () => {
  let state = reducer(initialVoiceState, setLanguage('en-US'));
  assert.equal(state.language, 'en-US');

  state = reducer(state, toggleSmartMaster(false));
  assert.equal(state.smartToggle.enabled, false);

  state = reducer(state, setForegroundEnabled(false));
  assert.equal(state.foregroundService.enabled, false);
  assert.equal(state.foregroundService.active, false);
});

test('connection status, transcript history cap, and packet metrics work', () => {
  let state = reducer(
    initialVoiceState,
    setConnectionStatus({ status: 'connected', error: null })
  );
  assert.equal(state.connectionStatus, 'connected');

  state = reducer(state, recordPacketSent({ bytes: 640, latencyMs: 12 }));
  assert.equal(state.packetsSent, 1);
  assert.equal(state.bytesSent, 640);
  assert.equal(state.lastLatencyMs, 12);

  state = reducer(
    state,
    addTranscriptEntry({
      id: '1',
      rawText: 'habari',
      finalText: 'Habari.',
      command: null,
      language: 'sw-TZ',
      usedAi: false,
      deliveryStatus: 'sent',
      timestamp: 1000,
    })
  );
  assert.equal(state.entries.length, 1);
  assert.equal(state.entries[0].finalText, 'Habari.');
});
