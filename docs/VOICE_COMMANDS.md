# VoiceTyperPC — Voice Command Reference Library

**Purpose:** Single source of truth for every voice command recognized by VoiceTyperPC, in Swahili, English, and Swanglish/Sheng. Say any phrase below (optionally followed by a period/question mark) and the matching action is executed at your Windows cursor.

**Where these live:** `src/utils/voiceCommands.ts` — `STANDALONE_COMMANDS` (exact-match phrases) and `COMMAND_PATTERNS` (trailing-phrase matches inside a longer utterance).

---

## 1. Clear / wipe text

| What you say | Windows action | Notes |
|---|---|---|
| `futa yote` | Clear all text / selection | Swahili |
| `safisha yote` | Clear all text / selection | Swahili |
| `futampaka` | Clear all text / selection | Swahili/Sheng (added) |
| `clear all` | Clear all text / selection | English |
| `clear` | Clear all text / selection | English short form |
| `wipe all` | Clear all text / selection | English variant (added) |

**Pattern matches (trailing inside a sentence):** `futa yote`, `safisha yote`, `futampaka`, `clear all` — each optionally followed by `.`, `!`, or `?`.

---

## 2. Delete last word / backspace

| What you say | Windows action | Notes |
|---|---|---|
| `futa` | Delete last word | Swahili short |
| `futa neno` | Delete last word | Swahili |
| `delete` | Delete last word | English |
| `undo` | Delete last word | English |
| `backspace` | Delete last word | English |
| `delete last` | Delete last word | English pattern |

**Pattern matches:** `futa neno`, `futa`, `backspace`, `delete last` — each optionally followed by `.`, `!`, or `?`.

---

## 3. New line (Enter)

| What you say | Windows action | Notes |
|---|---|---|
| `mstari mpya` | Press Enter | Swahili |
| `aya mpya` | Press Enter | Swahili/Sheng |
| `vuka msari` | Press Enter | Swahili (added — "open line") |
| `vuka mstari` | Press Enter | Swahili (added — "open line") |
| `new line` | Press Enter | English |
| `enter` | Press Enter | English short |
| `open line` | Press Enter | English variant (added) |
| `newline` | Press Enter | English one-word |

**Pattern matches:** `mstari mpya`, `aya mpya`, `vuka msari`, `vuka mstari`, `new line`, `newline` — each optionally followed by `.`, `!`, or `?`.

---

## 4. Submit / send (Enter)

| What you say | Windows action | Notes |
|---|---|---|
| `tuma sasa` | Press Enter | Swahili |
| `tuma` | Press Enter | Swahili short |
| `send` | Press Enter | English |
| `submit` | Press Enter | English |
| `press enter` | Press Enter | English |
| `submit text` | Press Enter | English |

**Pattern matches:** `tuma sasa`, `press enter`, `submit text` — each optionally followed by `.`, `!`, or `?`.

---

## 5. Punctuation — period / full stop

| What you say | Windows action | Notes |
|---|---|---|
| `nukta` | Insert `.` | Swahili |
| `period` | Insert `.` | English |
| `full stop` | Insert `.` | English |

**Pattern matches:** `nukta`, `full stop`, `period` — each optionally followed by `.`, `!`, or `?`.

---

## 6. Punctuation — comma

| What you say | Windows action | Notes |
|---|---|---|
| `mkato` | Insert `,` | Swahili |
| `comma` | Insert `,` | English |
| `koma` | Insert `,` | English variant (added) |

**Pattern matches:** `mkato`, `koma`, `comma` — each optionally followed by `.`, `!`, or `?`.

---

## 7. Punctuation — question mark

| What you say | Windows action | Notes |
|---|---|---|
| `swali` | Insert `?` | Swahili |
| `alama ya swali` | Insert `?` | Swahili |
| `question mark` | Insert `?` | English |

**Pattern matches:** `alama ya swali`, `question mark` — each optionally followed by `.`, `!`, or `?`.

---

## 8. Quick test phrases (typer screen, not PC commands)

These are sample dictation phrases on the app's Live Transcript screen — they are sent as text, not interpreted as commands:

- `Habari za asubuhi ndugu mstari mpya`
- `Niko njiani sasa hivi plz nukta`
- `Kwani mambo vipi leo`
- `Futa`

---

## 9. How commands are processed

1. Speech is captured (Hold-to-Talk or Hands-Free) with the selected language (`sw-TZ`, `sw-KE`, or `en-US`).
2. `applyLocalSmartClean()` runs first:
   - Slang cleanup (e.g. `plz` → `please`, `uh`/`um`/`eeeh` removed)
   - Auto-punctuation (capitalizes start, adds `.` or `?` if missing)
3. `extractVoiceCommand()` checks **STANDALONE_COMMANDS** (exact whole-phrase match) then **COMMAND_PATTERNS** (phrase at end of utterance).
4. If a command matches, `cleanedText` is cleared (the command phrase is stripped) and the matching `command` is sent to the PC over WebSocket port 8765.
5. `pc_bridge.py` maps the command to a Windows keystroke:
   - `backspace_word` → `Ctrl+Backspace`
   - `clear_all` → `Ctrl+A`, then `Backspace`
   - `new_line` / `submit_enter` → `Enter`
   - punctuation commands → typed directly at cursor

---

## 10. Supported languages

| Code | Label | Region |
|---|---|---|
| `sw-TZ` | Kiswahili | Tanzania |
| `sw-KE` | Swahili / Sheng | Kenya |
| `en-US` | English | United States |

**Note:** `sw-TZ` has no offline Soda language pack on some devices (`error 12`); online recognition still works. `sw-KE` and `en-US` work normally.

---

## 11. Usage tips

- Say commands clearly and as standalone phrases for best recognition: e.g. "futampaka" alone clears everything; "mstari mpya" alone starts a new line.
- Commands can also appear at the end of a longer utterance: "Niko njiani sasa hivi mstari mpya" → types the text then presses Enter.
- Language must match what you speak. Switch languages with the language chips on the Typer screen before dictating.
- Hold-to-Talk: hold the circle, speak the command, release. Hands-Free: tap Start once, speak naturally; commands are processed turn-by-turn until you tap Stop.
