import { sleep, type Transport } from './hid';
import { describeMods, hidKeyName, consumerKeyName } from './keycodes';
import { KEYS, defaultBindingFor } from './layout';

export type MouseAction =
  | 'left'
  | 'right'
  | 'middle'
  | 'back'
  | 'forward'
  | 'double'
  | 'wheelUp'
  | 'wheelDown';

export type MacroMode = 'once' | 'repeat' | 'hold' | 'untilAny';

export type Binding =
  | { type: 'none' }
  | { type: 'key'; mods: number; code: number }
  | { type: 'media'; usage: number }
  | { type: 'mouse'; action: MouseAction }
  | { type: 'macro'; mode: MacroMode; count: number; index: number }
  | { type: 'disable' }
  | { type: 'special'; bytes: [number, number, number, number] };

const MOUSE_ENCODE: Record<MouseAction, [number, number, number, number]> = {
  left: [0x01, 0x01, 0x01, 0x00],
  right: [0x01, 0x02, 0x01, 0x00],
  middle: [0x01, 0x03, 0x01, 0x00],
  back: [0x01, 0x04, 0x01, 0x00],
  forward: [0x01, 0x05, 0x01, 0x00],
  double: [0x01, 0x01, 0x02, 0x00],
  wheelUp: [0x01, 0x08, 0x00, 0x00],
  wheelDown: [0x01, 0x09, 0x00, 0x00],
};

const MOUSE_DECODE: Record<string, MouseAction> = {
  '1-1': 'left',
  '2-1': 'right',
  '3-1': 'middle',
  '4-1': 'back',
  '5-1': 'forward',
  '1-2': 'double',
  '8-0': 'wheelUp',
  '9-0': 'wheelDown',
};

export function decodeEntry(bytes: ArrayLike<number>, offset = 0): Binding {
  const b0 = bytes[offset] & 0xff;
  const b1 = bytes[offset + 1] & 0xff;
  const b2 = bytes[offset + 2] & 0xff;
  const b3 = bytes[offset + 3] & 0xff;
  if (b0 === 0x00 && b1 === 0x00 && b2 === 0x00 && b3 === 0x00) return { type: 'none' };
  if (b0 === 0x00) return { type: 'key', mods: b1, code: b2 };
  if (b0 === 0x01) {
    if (b2 === 0x02) return { type: 'mouse', action: 'double' };
    if (b1 === 0x08) return { type: 'mouse', action: 'wheelUp' };
    if (b1 === 0x09) return { type: 'mouse', action: 'wheelDown' };
    const action = MOUSE_DECODE[`${b1}-${b2}`];
    if (action) return { type: 'mouse', action };
    return { type: 'special', bytes: [b0, b1, b2, b3] };
  }
  if (b0 === 0x02) return { type: 'media', usage: (b2 << 8) | b3 };
  if (b0 === 0x03) {
    const mode: MacroMode =
      b1 === 0x02 ? 'hold' : b1 === 0x04 ? 'untilAny' : b2 > 1 ? 'repeat' : 'once';
    return { type: 'macro', mode, count: b2, index: b3 };
  }
  if (b0 === 0x05 && b1 === 0x03) return { type: 'disable' };
  return { type: 'special', bytes: [b0, b1, b2, b3] };
}

export function encodeBinding(binding: Binding): [number, number, number, number] {
  switch (binding.type) {
    case 'none':
      return [0, 0, 0, 0];
    case 'disable':
      return [0x05, 0x03, 0, 0];
    case 'key':
      return [0, binding.mods & 0xff, binding.code & 0xff, 0];
    case 'media':
      return [0x02, 0x00, (binding.usage >> 8) & 0xff, binding.usage & 0xff];
    case 'mouse':
      return MOUSE_ENCODE[binding.action];
    case 'macro': {
      const modeCode = binding.mode === 'hold' ? 0x02 : binding.mode === 'untilAny' ? 0x04 : 0x01;
      const count = binding.mode === 'repeat' ? Math.max(1, Math.min(255, binding.count || 1)) : 1;
      return [0x03, modeCode, count, binding.index & 0xff];
    }
    case 'special':
      return binding.bytes;
  }
}

export interface KeymapData {
  layer: number;
  size: number;
  count: number;
  data: Uint8Array;
}

/**
 * The trailing four bytes of a keymap write are `00 00 5A A5`, a marker rather
 * than a key entry. `data` in KeymapData therefore contains entries only; the
 * marker is appended on write and stripped on read.
 */
function lastSignature(data: Uint8Array): number {
  for (let t = Math.floor((data.length - 4) / 4) * 4; t >= 4; t -= 4) {
    if (data[t + 2] === 0x5a && data[t + 3] === 0xa5) return t;
  }
  return -1;
}

export function readKeymap(transport: Transport, layer: number): Promise<KeymapData> {
  return transport.exclusive(async () => {
    // The WK68 uses 96 slots, so its marker sits at 384 and a 512-byte read is
    // enough. The 1024 fallback covers 128-slot members of the same firmware
    // family; 384 is kept for devices that reject larger reads.
    for (const size of [512, 1024, 384]) {
      try {
        const raw = await transport.readBlock(0x03, layer, size);
        const entries = lastSignature(raw);
        if (entries >= 4) {
          return {
            layer,
            size: entries,
            count: entries / 4,
            data: raw.slice(0, entries),
          };
        }
      } catch {
        /* try the next size */
      }
    }
    throw new Error('Could not read the keymap: no trailing 5A A5 marker found (nothing was written)');
  });
}

export function writeKeymap(transport: Transport, layer: number, data: Uint8Array): Promise<void> {
  return transport.exclusive(async () => {
    if (data.length < 8 || data.length % 4 !== 0) throw new Error('Keymap block must be a multiple of 4 bytes');
    const out = new Uint8Array(data.length + 4);
    out.set(data);
    out[out.length - 2] = 0x5a;
    out[out.length - 1] = 0xa5;
    await transport.writeBlock(0x03, layer, out);
    await sleep(80);
  });
}

export function patchEntry(data: Uint8Array, index: number, binding: Binding): Uint8Array {
  const out = Uint8Array.from(data);
  const offset = index * 4;
  if (offset + 4 > out.length) throw new Error(`Keymap entry ${index} is outside the block`);
  out.set(encodeBinding(binding), offset);
  return out;
}

export function defaultMatrix(count = 96): Uint8Array {
  const data = new Uint8Array(count * 4);
  for (const key of KEYS) {
    if (key.matrix >= count) continue;
    const binding = defaultBindingFor(key);
    if (binding.type === 'key') {
      data.set([0, binding.mods, binding.code, 0], key.matrix * 4);
    } else if (binding.bytes) {
      data.set(binding.bytes, key.matrix * 4);
    }
  }
  return data;
}

export function bindingLabel(binding: Binding): string {
  switch (binding.type) {
    case 'none':
      return 'None';
    case 'disable':
      return 'Disabled';
    case 'key': {
      const mods = describeMods(binding.mods);
      return `${mods ? `${mods} + ` : ''}${hidKeyName(binding.code)}`;
    }
    case 'media':
      return consumerKeyName(binding.usage);
    case 'mouse':
      return mouseActionLabel(binding.action);
    case 'macro':
      return `Macro #${binding.index + 1} · ${macroModeLabel(binding.mode)}${
        binding.mode === 'repeat' ? ` ×${binding.count}` : ''
      }`;
    case 'special': {
      const [a, b, c, d] = binding.bytes;
      if (a === 0x0d) return 'Fn';
      if (a === 0x07 && d === 0x1d) return 'Knob';
      return `Special ${[a, b, c, d].map((v) => v.toString(16).padStart(2, '0')).join(' ')}`;
    }
  }
}

export function mouseActionLabel(action: MouseAction): string {
  const labels: Record<MouseAction, string> = {
    left: 'Mouse left click',
    right: 'Mouse right click',
    middle: 'Mouse middle click',
    back: 'Mouse back',
    forward: 'Mouse forward',
    double: 'Mouse double click',
    wheelUp: 'Wheel up',
    wheelDown: 'Wheel down',
  };
  return labels[action];
}

export function macroModeLabel(mode: MacroMode): string {
  const labels: Record<MacroMode, string> = {
    once: 'once',
    repeat: 'repeat',
    hold: 'while held',
    untilAny: 'until any key',
  };
  return labels[mode];
}
