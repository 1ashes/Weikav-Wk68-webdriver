export interface KeyOption {
  code: number;
  name: string;
  group: string;
}

const group = (name: string, entries: Array<[number, string]>): { name: string; keys: KeyOption[] } => ({
  name,
  keys: entries.map(([code, label]) => ({ code, name: label, group: name })),
});

export const HID_KEY_GROUPS = [
  group('Letters', [
    [0x04, 'A'], [0x05, 'B'], [0x06, 'C'], [0x07, 'D'], [0x08, 'E'], [0x09, 'F'],
    [0x0a, 'G'], [0x0b, 'H'], [0x0c, 'I'], [0x0d, 'J'], [0x0e, 'K'], [0x0f, 'L'],
    [0x10, 'M'], [0x11, 'N'], [0x12, 'O'], [0x13, 'P'], [0x14, 'Q'], [0x15, 'R'],
    [0x16, 'S'], [0x17, 'T'], [0x18, 'U'], [0x19, 'V'], [0x1a, 'W'], [0x1b, 'X'],
    [0x1c, 'Y'], [0x1d, 'Z'],
  ]),
  group('Numbers', [
    [0x1e, '1'], [0x1f, '2'], [0x20, '3'], [0x21, '4'], [0x22, '5'],
    [0x23, '6'], [0x24, '7'], [0x25, '8'], [0x26, '9'], [0x27, '0'],
  ]),
  group('Punctuation', [
    [0x2d, '-'], [0x2e, '='], [0x2f, '['], [0x30, ']'], [0x31, '\\'],
    [0x33, ';'], [0x34, "'"], [0x35, '`'], [0x36, ','], [0x37, '.'], [0x38, '/'],
  ]),
  group('Editing', [
    [0x28, 'Enter'], [0x29, 'Esc'], [0x2a, 'Backspace'], [0x2b, 'Tab'], [0x2c, 'Space'],
    [0x39, 'Caps Lock'], [0x49, 'Insert'], [0x4a, 'Home'], [0x4b, 'Page Up'],
    [0x4c, 'Delete'], [0x4d, 'End'], [0x4e, 'Page Down'],
  ]),
  group('Arrows', [
    [0x4f, '→ Right'], [0x50, '← Left'], [0x51, '↓ Down'], [0x52, '↑ Up'],
  ]),
  group('Modifiers', [
    [0xe0, 'Left Ctrl'], [0xe1, 'Left Shift'], [0xe2, 'Left Alt'], [0xe3, 'Left Win'],
    [0xe4, 'Right Ctrl'], [0xe5, 'Right Shift'], [0xe6, 'Right Alt'], [0xe7, 'Right Win'],
  ]),
  group('Function keys', [
    [0x3a, 'F1'], [0x3b, 'F2'], [0x3c, 'F3'], [0x3d, 'F4'], [0x3e, 'F5'], [0x3f, 'F6'],
    [0x40, 'F7'], [0x41, 'F8'], [0x42, 'F9'], [0x43, 'F10'], [0x44, 'F11'], [0x45, 'F12'],
    [0x46, 'Print Screen'], [0x47, 'Scroll Lock'], [0x48, 'Pause'], [0x65, 'Menu'],
  ]),
  group('Keypad', [
    [0x53, 'Num Lock'], [0x54, 'KP /'], [0x55, 'KP *'], [0x56, 'KP -'], [0x57, 'KP +'],
    [0x58, 'KP Enter'], [0x59, 'KP 1'], [0x5a, 'KP 2'], [0x5b, 'KP 3'], [0x5c, 'KP 4'],
    [0x5d, 'KP 5'], [0x5e, 'KP 6'], [0x5f, 'KP 7'], [0x60, 'KP 8'], [0x61, 'KP 9'],
    [0x62, 'KP 0'], [0x63, 'KP .'],
  ]),
];

export const CONSUMER_KEYS: KeyOption[] = [
  [0x00cd, 'Play / Pause'], [0x00b0, 'Play'], [0x00b1, 'Pause'], [0x00b7, 'Stop'],
  [0x00b5, 'Next track'], [0x00b6, 'Previous track'], [0x00b3, 'Fast forward'], [0x00b4, 'Rewind'],
  [0x00e2, 'Mute'], [0x00e9, 'Volume up'], [0x00ea, 'Volume down'],
  [0x0183, 'Browser home'], [0x0221, 'Browser search'], [0x0224, 'Browser back'],
  [0x0225, 'Browser forward'], [0x0226, 'Browser stop'], [0x0227, 'Browser refresh'],
  [0x022a, 'Browser bookmarks'], [0x0192, 'Calculator'], [0x018a, 'Email'],
  [0x0223, 'Home page'], [0x0067, 'Brightness up'], [0x0068, 'Brightness down'],
].map(([code, name]) => ({ code: code as number, name: name as string, group: 'Media & system' }));

export const HID_KEYS: KeyOption[] = HID_KEY_GROUPS.flatMap((g) => g.keys);

const hidNames = new Map<number, string>();
for (const key of HID_KEYS) if (!hidNames.has(key.code)) hidNames.set(key.code, key.name);

const consumerNames = new Map<number, string>();
for (const key of CONSUMER_KEYS) consumerNames.set(key.code, key.name);

export function hidKeyName(code: number): string {
  return hidNames.get(code) ?? `HID 0x${code.toString(16).padStart(2, '0')}`;
}

export function consumerKeyName(usage: number): string {
  return consumerNames.get(usage) ?? `Consumer 0x${usage.toString(16).padStart(4, '0')}`;
}

export interface ModifierDef {
  bit: number;
  name: string;
  usage: number;
}

export const MODIFIERS: ModifierDef[] = [
  { bit: 0x01, name: 'L Ctrl', usage: 0xe0 },
  { bit: 0x02, name: 'L Shift', usage: 0xe1 },
  { bit: 0x04, name: 'L Alt', usage: 0xe2 },
  { bit: 0x08, name: 'L Win', usage: 0xe3 },
  { bit: 0x10, name: 'R Ctrl', usage: 0xe4 },
  { bit: 0x20, name: 'R Shift', usage: 0xe5 },
  { bit: 0x40, name: 'R Alt', usage: 0xe6 },
  { bit: 0x80, name: 'R Win', usage: 0xe7 },
];

export function describeMods(mods: number): string {
  if (!mods) return '';
  return MODIFIERS.filter((m) => mods & m.bit)
    .map((m) => m.name.replace(/^L /, ''))
    .join(' + ');
}

/** Map a DOM KeyboardEvent.code to a HID keyboard usage. */
export function hidFromEventCode(code: string): number | null {
  if (code.startsWith('Key') && code.length === 4) {
    return 0x04 + (code.charCodeAt(3) - 65);
  }
  if (code.startsWith('Digit') && code.length === 6) {
    const digit = Number(code[5]);
    return digit === 0 ? 0x27 : 0x1e + digit - 1;
  }
  if (code.startsWith('Numpad')) {
    const map: Record<string, number> = {
      NumpadDivide: 0x54, NumpadMultiply: 0x55, NumpadSubtract: 0x56, NumpadAdd: 0x57,
      NumpadEnter: 0x58, NumpadDecimal: 0x63, Numpad0: 0x62, Numpad1: 0x59, Numpad2: 0x5a,
      Numpad3: 0x5b, Numpad4: 0x5c, Numpad5: 0x5d, Numpad6: 0x5e, Numpad7: 0x5f,
      Numpad8: 0x60, Numpad9: 0x61,
    };
    return map[code] ?? null;
  }
  const map: Record<string, number> = {
    Escape: 0x29, Tab: 0x2b, CapsLock: 0x39, Enter: 0x28, Backspace: 0x2a, Space: 0x2c,
    Minus: 0x2d, Equal: 0x2e, BracketLeft: 0x2f, BracketRight: 0x30, Backslash: 0x31,
    Semicolon: 0x33, Quote: 0x34, Backquote: 0x35, Comma: 0x36, Period: 0x37, Slash: 0x38,
    Insert: 0x49, Home: 0x4a, PageUp: 0x4b, Delete: 0x4c, End: 0x4d, PageDown: 0x4e,
    ArrowRight: 0x4f, ArrowLeft: 0x50, ArrowDown: 0x51, ArrowUp: 0x52,
    PrintScreen: 0x46, ScrollLock: 0x47, Pause: 0x48, ContextMenu: 0x65,
    ControlLeft: 0xe0, ShiftLeft: 0xe1, AltLeft: 0xe2, MetaLeft: 0xe3,
    ControlRight: 0xe4, ShiftRight: 0xe5, AltRight: 0xe6, MetaRight: 0xe7,
  };
  if (code in map) return map[code];
  if (code.startsWith('F') && code.length <= 3) {
    const n = Number(code.slice(1));
    if (n >= 1 && n <= 12) return 0x39 + n;
  }
  return null;
}

export const mouseButtonName = (code: number): string => {
  const names: Record<number, string> = { 1: 'Left click', 2: 'Right click', 4: 'Middle click' };
  return names[code] ?? `Mouse 0x${code.toString(16)}`;
};
