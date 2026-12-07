/**
 * WK68 physical layout, LED map and assumed matrix map.
 *
 * The LED indices come from the WK68 vendor driver (via pavanjvm/wk68-control):
 *   led = column * 6 + vertical slot, vertical slot 1..5, columns 0..15.
 * Slot 0 of every column (indices 0, 6, 12, …) is unused, giving 96 LED slots
 * for 66 physical keys.
 *
 * Matrix indices are ASSUMED to equal LED indices until the first hardware
 * probe confirms them. The Backup & tools screen reads the real matrix block and the Keymap
 * tab labels itself experimental until that is verified.
 */

export interface KeyDef {
  id: string;
  label: string;
  sub?: string;
  led: number;
  matrix: number;
  hid: number;
  mods: number;
  x: number;
  y: number;
  w: number;
  row: number;
  special?: 'fn' | 'knob';
}

interface KeySeed {
  label: string;
  led: number;
  hid: number;
  w?: number;
  gapBefore?: number;
  sub?: string;
  special?: 'fn' | 'knob';
  mods?: number;
}

const ROWS: KeySeed[][] = [
  [
    { label: 'Esc', led: 1, hid: 0x29 },
    { label: '1', led: 7, hid: 0x1e, sub: '!' },
    { label: '2', led: 13, hid: 0x1f, sub: '@' },
    { label: '3', led: 19, hid: 0x20, sub: '#' },
    { label: '4', led: 25, hid: 0x21, sub: '$' },
    { label: '5', led: 31, hid: 0x22, sub: '%' },
    { label: '6', led: 37, hid: 0x23, sub: '^' },
    { label: '7', led: 43, hid: 0x24, sub: '&' },
    { label: '8', led: 49, hid: 0x25, sub: '*' },
    { label: '9', led: 55, hid: 0x26, sub: '(' },
    { label: '0', led: 61, hid: 0x27, sub: ')' },
    { label: '-', led: 67, hid: 0x2d, sub: '_' },
    { label: '=', led: 73, hid: 0x2e, sub: '+' },
    { label: '⌫', led: 79, hid: 0x2a, w: 1.7, sub: 'Backspace' },
  ],
  [
    { label: 'Tab', led: 2, hid: 0x2b, w: 1.35, sub: '⇥' },
    { label: 'Q', led: 8, hid: 0x14 },
    { label: 'W', led: 14, hid: 0x1a },
    { label: 'E', led: 20, hid: 0x08 },
    { label: 'R', led: 26, hid: 0x15 },
    { label: 'T', led: 32, hid: 0x17 },
    { label: 'Y', led: 38, hid: 0x1c },
    { label: 'U', led: 44, hid: 0x18 },
    { label: 'I', led: 50, hid: 0x0c },
    { label: 'O', led: 56, hid: 0x12 },
    { label: 'P', led: 62, hid: 0x13 },
    { label: '[', led: 68, hid: 0x2f, sub: '{' },
    { label: ']', led: 74, hid: 0x30, sub: '}' },
    { label: '\\', led: 80, hid: 0x31, w: 1.35, sub: '|' },
    { label: 'Del', led: 92, hid: 0x4c, gapBefore: 0.3 },
  ],
  [
    { label: 'Caps', led: 3, hid: 0x39, w: 1.6, sub: 'Lock' },
    { label: 'A', led: 9, hid: 0x04 },
    { label: 'S', led: 15, hid: 0x16 },
    { label: 'D', led: 21, hid: 0x07 },
    { label: 'F', led: 27, hid: 0x09 },
    { label: 'G', led: 33, hid: 0x0a },
    { label: 'H', led: 39, hid: 0x0b },
    { label: 'J', led: 45, hid: 0x0d },
    { label: 'K', led: 51, hid: 0x0e },
    { label: 'L', led: 57, hid: 0x0f },
    { label: ';', led: 63, hid: 0x33, sub: ':' },
    { label: "'", led: 69, hid: 0x34, sub: '"' },
    { label: 'Return', led: 81, hid: 0x28, w: 1.8, sub: '↵' },
    { label: 'PgUp', led: 93, hid: 0x4b, gapBefore: 0.3 },
  ],
  [
    { label: 'Shift', led: 4, hid: 0xe1, w: 2.0, sub: '⇧' },
    { label: 'Z', led: 10, hid: 0x1d },
    { label: 'X', led: 16, hid: 0x1b },
    { label: 'C', led: 22, hid: 0x06 },
    { label: 'V', led: 28, hid: 0x19 },
    { label: 'B', led: 34, hid: 0x05 },
    { label: 'N', led: 40, hid: 0x11 },
    { label: 'M', led: 46, hid: 0x10 },
    { label: ',', led: 52, hid: 0x36, sub: '<' },
    { label: '.', led: 58, hid: 0x37, sub: '>' },
    { label: '/', led: 64, hid: 0x38, sub: '?' },
    { label: 'Shift', led: 82, hid: 0xe5, w: 1.55, sub: '⇧' },
    { label: '↑', led: 88, hid: 0x52 },
    { label: 'PgDn', led: 94, hid: 0x4e, gapBefore: 0.3 },
  ],
  [
    { label: 'Ctrl', led: 5, hid: 0xe0, w: 1.2 },
    { label: 'Win', led: 11, hid: 0xe3, w: 1.2, sub: '◇' },
    { label: 'Alt', led: 17, hid: 0xe2, w: 1.2 },
    { label: 'Space', led: 35, hid: 0x2c, w: 5.0 },
    { label: 'Alt', led: 53, hid: 0xe6, w: 1.2 },
    { label: 'Fn', led: 59, hid: 0, w: 1.2, special: 'fn' },
    { label: '←', led: 83, hid: 0x50, gapBefore: 1.75 },
    { label: '↓', led: 89, hid: 0x51 },
    { label: '→', led: 95, hid: 0x4f },
  ],
];

function buildKeys(): KeyDef[] {
  const keys: KeyDef[] = [];
  ROWS.forEach((row, rowIndex) => {
    let x = 0;
    for (const seed of row) {
      x += seed.gapBefore ?? 0;
      const width = seed.w ?? 1;
      keys.push({
        id: `${rowIndex}-${seed.led}`,
        label: seed.label,
        sub: seed.sub,
        led: seed.led,
        matrix: seed.led,
        hid: seed.hid,
        mods: seed.mods ?? 0,
        x,
        y: rowIndex,
        w: width,
        row: rowIndex,
        special: seed.special,
      });
      x += width;
    }
  });
  return keys;
}

export const KEYS: KeyDef[] = buildKeys();
export const KEY_BY_LED = new Map(KEYS.map((key) => [key.led, key]));
export const KEY_BY_MATRIX = new Map(KEYS.map((key) => [key.matrix, key]));
export const KEYBOARD_WIDTH = 16;
export const KEYBOARD_HEIGHT = ROWS.length;
export const LED_COUNT = 96;
export const MATRIX_LEN_ASSUMED = 96;

export interface DefaultBinding {
  type: 'key' | 'special';
  mods: number;
  code: number;
  bytes?: [number, number, number, number];
}

export function defaultBindingFor(key: KeyDef): DefaultBinding {
  if (key.special === 'fn') return { type: 'special', mods: 0, code: 0, bytes: [0x0d, 0x00, 0x00, 0x00] };
  if (key.special === 'knob') return { type: 'special', mods: 0, code: 0, bytes: [0x07, 0x00, 0x00, 0x1d] };
  return { type: 'key', mods: key.mods, code: key.hid };
}
