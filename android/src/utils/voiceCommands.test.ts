import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLocalSmartClean,
  extractVoiceCommand,
  normalizeBilingualText,
} from './voiceCommands';

test('extractVoiceCommand detects standalone Swahili and English commands', () => {
  assert.deepEqual(extractVoiceCommand('Futa'), {
    textWithoutCommand: '',
    command: 'backspace_word',
  });
  assert.deepEqual(extractVoiceCommand('Mstari mpya'), {
    textWithoutCommand: '',
    command: 'new_line',
  });
  assert.deepEqual(extractVoiceCommand('Futa yote'), {
    textWithoutCommand: '',
    command: 'clear_all',
  });
  assert.deepEqual(extractVoiceCommand('New line'), {
    textWithoutCommand: '',
    command: 'new_line',
  });
});

test('extractVoiceCommand strips trailing command from dictated Swahili sentence', () => {
  const result = extractVoiceCommand('Habari za asubuhi ndugu mstari mpya');
  assert.equal(result.textWithoutCommand, 'Habari za asubuhi ndugu');
  assert.equal(result.command, 'new_line');
});

test('normalizeBilingualText cleans fillers, preserves Swahili Unicode, and adds smart punctuation', () => {
  const cleaned = normalizeBilingualText('um habari za leo plz', {
    autoPunctuation: true,
    slangClean: true,
  });
  assert.equal(cleaned, 'Habari za leo please.');

  const question = normalizeBilingualText('kwani mambo vipi leo', {
    autoPunctuation: true,
    slangClean: true,
  });
  assert.equal(question, 'Kwani mambo vipi leo?');

  const unicodeSwahili = normalizeBilingualText("ng'ombe wamekula nyasi", {
    autoPunctuation: true,
    slangClean: false,
  });
  assert.equal(unicodeSwahili, "Ng'ombe wamekula nyasi.");
});

test('applyLocalSmartClean falls back deterministically when offline', () => {
  const res = applyLocalSmartClean(
    'eeeh niko njiani sasa hivi nukta',
    {
      language: 'sw-TZ',
      autoPunctuation: true,
      slangClean: true,
      voiceCommands: true,
    },
    'Offline / local rules active'
  );
  assert.equal(res.cleanedText, 'Niko njiani sasa hivi.');
  assert.equal(res.command, 'punctuation_period');
  assert.equal(res.usedAi, false);
  assert.equal(res.fallbackReason, 'Offline / local rules active');
});
