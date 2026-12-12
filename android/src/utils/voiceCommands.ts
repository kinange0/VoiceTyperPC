export type VoiceCommandType =
  | 'backspace_word'
  | 'clear_all'
  | 'new_line'
  | 'submit_enter'
  | 'punctuation_period'
  | 'punctuation_comma'
  | 'punctuation_question';

export interface SmartCleanOptions {
  language: 'sw-TZ' | 'sw-KE' | 'en-US';
  autoPunctuation: boolean;
  slangClean: boolean;
  voiceCommands: boolean;
}

export interface SmartCleanResult {
  cleanedText: string;
  command: VoiceCommandType | null;
  usedAi: boolean;
  fallbackReason?: string;
}

interface CommandPattern {
  pattern: RegExp;
  command: VoiceCommandType;
}

const COMMAND_PATTERNS: CommandPattern[] = [
  { pattern: /\b(futa\s+yote|safisha\s+yote|futampaka|clear\s+all)\b[.!?]*$/i, command: 'clear_all' },
  { pattern: /\b(futa\s+neno|futa|backspace|delete\s+last)\b[.!?]*$/i, command: 'backspace_word' },
  { pattern: /\b(mstari\s+mpya|aya\s+mpya|vuka\s+msari|vuka\s+mstari|new\s+line|newline)\b[.!?]*$/i, command: 'new_line' },
  { pattern: /\b(tuma\s+sasa|press\s+enter|submit\s+text)\b[.!?]*$/i, command: 'submit_enter' },
  { pattern: /\b(alama\s+ya\s+swali|question\s+mark)\b[.!?]*$/i, command: 'punctuation_question' },
  { pattern: /\b(nukta|full\s+stop|period)\b[.!?]*$/i, command: 'punctuation_period' },
  { pattern: /\b(mkato|koma|comma)\b[.!?]*$/i, command: 'punctuation_comma' },
];

const STANDALONE_COMMANDS: Array<{ exact: RegExp; command: VoiceCommandType }> = [
  { exact: /^(futa\s+yote|safisha\s+yote|futampaka|clear\s+all|clear|wipe\s+all)$/i, command: 'clear_all' },
  { exact: /^(futa|futa\s+neno|delete|undo|backspace)$/i, command: 'backspace_word' },
  { exact: /^(mstari\s+mpya|aya\s+mpya|vuka\s+msari|vuka\s+mstari|new\s+line|enter|open\s+line)$/i, command: 'new_line' },
  { exact: /^(tuma\s+sasa|tuma|send|submit|press\s+enter|submit\s+text)$/i, command: 'submit_enter' },
  { exact: /^(nukta|period|full\s+stop)$/i, command: 'punctuation_period' },
  { exact: /^(mkato|koma|comma)$/i, command: 'punctuation_comma' },
  { exact: /^(swali|alama\s+ya\s+swali|question\s+mark)$/i, command: 'punctuation_question' },
];

const SLANG_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bplz\b/gi, 'please'],
  [/\bthx\b/gi, 'thanks'],
  [/\bbcz\b/gi, 'because'],
  [/\bcoz\b/gi, 'because'],
  [/\bngoja kwanza\b/gi, 'ngoja kwanza'],
  [/\bpoa sana\b/gi, 'poa sana'],
  [/\bniko poa\b/gi, 'niko poa'],
  [/\buh+\b/gi, ''],
  [/\bum+\b/gi, ''],
  [/\beeeh+\b/gi, ''],
];

const QUESTION_LEADERS =
  /^(je|kwani|vipi|lini|wapi|nani|kwa\s+nini|mbona|who|what|where|when|why|how|is|are|do|does|did|can|could|will|would)\b/i;

export function extractVoiceCommand(
  rawText: string,
  enableVoiceCommands = true
): { textWithoutCommand: string; command: VoiceCommandType | null } {
  const trimmed = rawText.trim();
  if (!trimmed || !enableVoiceCommands) {
    return { textWithoutCommand: trimmed, command: null };
  }

  for (const item of STANDALONE_COMMANDS) {
    if (item.exact.test(trimmed)) {
      return { textWithoutCommand: '', command: item.command };
    }
  }

  for (const item of COMMAND_PATTERNS) {
    if (item.pattern.test(trimmed)) {
      const stripped = trimmed.replace(item.pattern, '').trim();
      return { textWithoutCommand: stripped, command: item.command };
    }
  }

  return { textWithoutCommand: trimmed, command: null };
}

export function normalizeBilingualText(
  text: string,
  options: Pick<SmartCleanOptions, 'autoPunctuation' | 'slangClean'>
): string {
  let result = text.replace(/\s+/g, ' ').trim();
  if (!result) return '';

  if (options.slangClean) {
    for (const [pattern, replacement] of SLANG_REPLACEMENTS) {
      result = result.replace(pattern, replacement);
    }
    result = result.replace(/\s+/g, ' ').trim();
    result = result.replace(/\s+([,.?!])/g, '$1');
  }

  if (!result) return '';

  if (options.autoPunctuation) {
    result = result.charAt(0).toUpperCase() + result.slice(1);
    const hasEndingPunct = /[.!?,;:]$/.test(result);
    if (!hasEndingPunct) {
      if (QUESTION_LEADERS.test(result) || /\b(sivyo|au\s+sio|eti|right)\s*$/i.test(result)) {
        result = `${result}?`;
      } else {
        result = `${result}.`;
      }
    }
  }

  return result;
}

export function applyLocalSmartClean(
  rawText: string,
  options: SmartCleanOptions,
  fallbackReason?: string
): SmartCleanResult {
  const { textWithoutCommand, command } = extractVoiceCommand(
    rawText,
    options.voiceCommands
  );

  let cleanedText = normalizeBilingualText(textWithoutCommand, {
    autoPunctuation: options.autoPunctuation,
    slangClean: options.slangClean,
  });

  if (command === 'punctuation_period' && cleanedText && !/[.!?]$/.test(cleanedText)) {
    cleanedText = `${cleanedText}.`;
  } else if (command === 'punctuation_comma' && cleanedText && !/,$/.test(cleanedText)) {
    cleanedText = `${cleanedText.replace(/[.!?]+$/, '')},`;
  } else if (command === 'punctuation_question' && cleanedText && !/\?$/.test(cleanedText)) {
    cleanedText = `${cleanedText.replace(/[.!]+$/, '')}?`;
  }

  return {
    cleanedText,
    command,
    usedAi: false,
    ...(fallbackReason ? { fallbackReason } : {}),
  };
}

export function formatCommandLabel(command: VoiceCommandType): string {
  switch (command) {
    case 'backspace_word':
      return 'Delete last word';
    case 'clear_all':
      return 'Clear line / selection';
    case 'new_line':
      return 'New line (Enter)';
    case 'submit_enter':
      return 'Submit (Enter)';
    case 'punctuation_period':
      return 'Insert period (.)';
    case 'punctuation_comma':
      return 'Insert comma (,)';
    case 'punctuation_question':
      return 'Insert question (?)';
  }
}
