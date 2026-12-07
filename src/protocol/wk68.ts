import { REPORT_LEN, sleep, type Transport } from './hid';
import { LED_COUNT } from './layout';

export const CONFIG_SIZE = 136;
export const CONFIG_SIGNATURE_AT = 134;
export const MODEL_A = 0x01;
export const MODEL_B = 0xca;

export interface ModelInfo {
  a: number;
  b: number;
  signature: string;
  name: string;
  supported: boolean;
}

export interface EffectDef {
  id: number;
  name: string;
}

export const EFFECTS: EffectDef[] = [
  { id: 0, name: 'Off' },
  { id: 1, name: 'Fixed On' },
  { id: 2, name: 'Respire' },
  { id: 3, name: 'Rainbow' },
  { id: 4, name: 'Flash Away' },
  { id: 5, name: 'Raindrops' },
  { id: 6, name: 'Rainbow Wheel' },
  { id: 7, name: 'Ripples Shining' },
  { id: 8, name: 'Stars Twinkle' },
  { id: 10, name: 'Retro Snake' },
  { id: 11, name: 'Neon Stream' },
  { id: 12, name: 'Reaction' },
  { id: 13, name: 'Sine Wave' },
  { id: 15, name: 'Rotating Windmill' },
  { id: 16, name: 'Colorful Waterfall' },
  { id: 17, name: 'Blossoming' },
  { id: 21, name: 'Custom Per-Key' },
];

export const BOTTOM_MODES = ['Off', 'Rainbow', 'Mixed breathing', 'Static', 'Breathing'];
export const BOTTOM_COLORS = ['Red', 'Green', 'Blue', 'Yellow', 'Cyan', 'Magenta', 'White'];

export interface EffectSlot {
  brightness: number;
  speed: number;
  low: number;
}

export interface BottomState {
  mode: number;
  color: number;
  brightness: number;
  speed: number;
  multicolor: boolean;
}

export interface WkConfigState {
  customPerKey: boolean;
  effectId: number;
  brightness: number;
  speed: number;
  bottom: BottomState;
  effectSettings: Record<number, EffectSlot>;
}

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

// The config list uses vendor effect IDs for UI slots, while the firmware's
// active-effect byte at offset 10 uses the SinoWealth hardware effect number.
export const HARDWARE_EFFECT_IDS: Record<number, number> = {
  0: 0,
  1: 1,
  2: 3,
  3: 2,
  4: 19,
  5: 15,
  6: 13,
  7: 20,
  8: 16,
  10: 5,
  11: 7,
  12: 17,
  13: 12,
  15: 28,
  16: 30,
  17: 14,
};

// RGB table slots are ordered like the firmware effect list, not the config IDs.
export const EFFECT_COLOR_SLOTS: Record<number, number> = {
  1: 0,
  2: 1,
  3: 2,
  4: 3,
  5: 4,
  6: 5,
  7: 6,
  8: 7,
  10: 9,
  11: 10,
  12: 11,
  13: 12,
  15: 14,
  16: 15,
  17: 16,
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function modelName(a: number, b: number): string {
  if (a === MODEL_A && b === MODEL_B) return 'Weikav WK68';
  return `Unknown SinoWealth device (${a.toString(16)} ${b.toString(16)})`;
}

export async function queryModel(transport: Transport): Promise<ModelInfo> {
  return transport.exclusive(async () => {
    const request = new Uint8Array(REPORT_LEN);
    request[0] = 0x06;
    request[1] = 0x82;
    request[2] = 0x01;
    request[4] = 0x01;
    request[6] = 0x06;
    const expected = [0x06, 0x82, 0x01, 0x00, 0x01, 0x00, 0x06];
    let last: Uint8Array | null = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      await transport.send(request);
      await sleep(15 + attempt * 25);
      last = await transport.receive();
      if (expected.every((value, index) => last![index] === value)) {
        return {
          a: last[12],
          b: last[13],
          signature: `${last[12].toString(16).padStart(2, '0').toUpperCase()} ${last[13]
            .toString(16)
            .padStart(2, '0')
            .toUpperCase()}`,
          name: modelName(last[12], last[13]),
          supported: last[12] === MODEL_A && last[13] === MODEL_B,
        };
      }
    }
    throw new Error(
      `No model response from the keyboard (last header: ${
        last ? Array.from(last.slice(0, 8), (v) => v.toString(16).padStart(2, '0')).join(' ') : 'none'
      })`,
    );
  });
}

function readConfigInner(transport: Transport): Promise<Uint8Array> {
  return (async () => {
    const request = new Uint8Array(REPORT_LEN);
    request[0] = 0x06;
    request[1] = 0x84;
    request[4] = 0x01;
    request[6] = 0x80;
    for (let attempt = 0; attempt < 5; attempt++) {
      await transport.send(request);
      await sleep(25 + attempt * 25);
      const response = await transport.receive();
      if (
        response[0] === 0x06 &&
        response[1] === 0x84 &&
        response[CONFIG_SIGNATURE_AT] === 0x5a &&
        response[CONFIG_SIGNATURE_AT + 1] === 0xa5
      ) {
        return response.slice(0, CONFIG_SIZE);
      }
    }
    throw new Error('Config read failed: no 5A A5 signature at byte 134 (nothing was written)');
  })();
}

export function readConfig(transport: Transport): Promise<Uint8Array> {
  return transport.exclusive(() => readConfigInner(transport));
}

function writeConfigInner(transport: Transport, config: Uint8Array): Promise<void> {
  return (async () => {
    if (config.length < CONFIG_SIZE) throw new Error(`Config must be ${CONFIG_SIZE} bytes`);
    if (config[CONFIG_SIGNATURE_AT] !== 0x5a || config[CONFIG_SIGNATURE_AT + 1] !== 0xa5) {
      throw new Error('Refusing to write config without the 5A A5 marker');
    }
    const packet = new Uint8Array(REPORT_LEN);
    packet.set(config.subarray(0, CONFIG_SIZE));
    packet[0] = 0x06;
    packet[1] = 0x04;
    packet[4] = 0x01;
    packet[6] = 0x80;
    await transport.send(packet);
    await sleep(70);
  })();
}

export function writeConfig(transport: Transport, config: Uint8Array): Promise<void> {
  return transport.exclusive(() => writeConfigInner(transport, config));
}

function writeEffectColorInner(transport: Transport, effectId: number, color: Rgb): Promise<void> {
  return (async () => {
    const slot = EFFECT_COLOR_SLOTS[effectId];
    if (slot == null) throw new Error(`Effect ${effectId} does not have a colour-table slot`);
    const table = await readEffectColorTableInner(transport);
    const offset = 21 * (slot + 1);
    table[offset] = color.r & 0xff;
    table[offset + 1] = color.g & 0xff;
    table[offset + 2] = color.b & 0xff;
    await transport.writeBlock(0x0a, 0, table);
    await sleep(50);
    const verified = await readEffectColorTableInner(transport);
    if (
      verified[offset] !== table[offset] ||
      verified[offset + 1] !== table[offset + 1] ||
      verified[offset + 2] !== table[offset + 2]
    ) {
      throw new Error('The keyboard did not retain the selected effect colour');
    }
  })();
}

async function readEffectColorTableInner(transport: Transport): Promise<Uint8Array> {
  const table = await transport.readBlock(0x0a, 0, 512);
  if (table[506] !== 0x5a || table[507] !== 0xa5) {
    throw new Error('Could not verify the effect colour table signature');
  }
  return table;
}

export function readEffectColors(transport: Transport): Promise<Record<number, Rgb>> {
  return transport.exclusive(async () => {
    const table = await readEffectColorTableInner(transport);
    const colors: Record<number, Rgb> = {};
    for (const [effectId, slot] of Object.entries(EFFECT_COLOR_SLOTS)) {
      const offset = 21 * (slot + 1);
      colors[Number(effectId)] = {
        r: table[offset],
        g: table[offset + 1],
        b: table[offset + 2],
      };
    }
    return colors;
  });
}

export function writeStaticColor(transport: Transport, color: Rgb): Promise<void> {
  return transport.exclusive(() => writeEffectColorInner(transport, 1, color));
}

/** 96 RGB triplets, interleaved. Writes the vendor's three 126-byte planes. */
function writePerKeyInner(transport: Transport, colors: Uint8Array): Promise<void> {
  return (async () => {
    if (colors.length < LED_COUNT * 3) throw new Error('Expected 96 × RGB values');
    const packet = new Uint8Array(REPORT_LEN);
    packet[0] = 0x06;
    packet[1] = 0x06;
    packet[4] = 0x01;
    packet[6] = 0x7a;
    packet[7] = 0x01;
    for (let led = 0; led < LED_COUNT; led++) {
      packet[8 + led] = colors[led * 3];
      packet[134 + led] = colors[led * 3 + 1];
      packet[260 + led] = colors[led * 3 + 2];
    }
    await transport.send(packet);
    await sleep(50);
  })();
}

export function writePerKeyColors(transport: Transport, colors: Uint8Array): Promise<void> {
  return transport.exclusive(() => writePerKeyInner(transport, colors));
}

/**
 * Best-effort read of the per-key colour block (0x86, the read counterpart of
 * the vendor's 0x06 write). Layout is assumed to mirror the write: three
 * 126-byte planes inside the chunk. Returns null if the firmware does not
 * answer. This is read-only and safe to attempt.
 */
export function readPerKeyColors(transport: Transport): Promise<Uint8Array | null> {
  return transport.exclusive(async () => {
    for (const size of [378, 512]) {
      try {
        const data = await transport.readBlock(0x06, 0, size);
        const cmd = transport.last?.[1];
        if (cmd !== 0x86 && cmd !== 0x06) continue;
        const colors = new Uint8Array(LED_COUNT * 3);
        for (let led = 0; led < LED_COUNT; led++) {
          colors[led * 3] = data[led] ?? 0;
          colors[led * 3 + 1] = data[126 + led] ?? 0;
          colors[led * 3 + 2] = data[252 + led] ?? 0;
        }
        return colors;
      } catch {
        /* try the next size */
      }
    }
    return null;
  });
}

export function parseConfig(config: Uint8Array): WkConfigState {
  const effectId = config[18] ?? 0;
  const offset = 64 + 2 * effectId;
  const effectSettings: Record<number, EffectSlot> = {};
  for (const effect of EFFECTS) {
    const at = 64 + 2 * effect.id;
    if (at + 1 >= CONFIG_SIGNATURE_AT) continue;
    effectSettings[effect.id] = {
      brightness: config[at] || 1,
      speed: (config[at + 1] >> 4) & 0x0f,
      low: config[at + 1] & 0x0f,
    };
  }
  return {
    customPerKey: (config[17] ?? 0) !== 0,
    effectId,
    brightness: (config[offset] ?? 0) || 1,
    speed: ((config[offset + 1] ?? 0) >> 4) & 0x0f,
    bottom: {
      mode: clamp(config[26] ?? 0, 0, BOTTOM_MODES.length - 1),
      color: clamp(config[27] ?? 0, 0, BOTTOM_COLORS.length - 1),
      brightness: clamp(config[28] ?? 4, 0, 4),
      speed: clamp(config[29] ?? 0, 0, 4),
      multicolor: (config[30] ?? 0) !== 0,
    },
    effectSettings,
  };
}

export interface LightingPatch {
  effectId: number;
  brightness: number;
  speed: number;
  bottom?: BottomState;
  effectColor?: Rgb | null;
  perKey?: Uint8Array | null;
}

export function patchConfig(config: Uint8Array, patch: LightingPatch): Uint8Array {
  const out = Uint8Array.from(config);
  out[17] = patch.effectId === 21 ? 1 : 0;
  out[18] = patch.effectId & 0xff;
  if (patch.effectId !== 21 && HARDWARE_EFFECT_IDS[patch.effectId] != null) {
    out[10] = HARDWARE_EFFECT_IDS[patch.effectId];
  }
  if (patch.bottom) {
    out[26] = clamp(patch.bottom.mode, 0, BOTTOM_MODES.length - 1);
    out[27] = clamp(patch.bottom.color, 0, BOTTOM_COLORS.length - 1);
    out[28] = clamp(patch.bottom.brightness, 0, 4);
    // Keep the device's byte 29 unchanged; bottom-light speed is not reliable.
    out[30] = patch.bottom.multicolor ? 1 : 0;
  }
  const offset = 64 + 2 * patch.effectId;
  if (offset + 1 < CONFIG_SIGNATURE_AT) {
    out[offset] = clamp(patch.brightness, 1, 4);
    out[offset + 1] = (out[offset + 1] & 0x0f) | ((clamp(patch.speed, 0, 4) & 0x0f) << 4);
  }
  out[CONFIG_SIGNATURE_AT] = 0x5a;
  out[CONFIG_SIGNATURE_AT + 1] = 0xa5;
  return out;
}

export function applyLighting(transport: Transport, patch: LightingPatch): Promise<Uint8Array> {
  return transport.exclusive(async () => {
    if (patch.perKey) {
      await writePerKeyInner(transport, patch.perKey);
      await sleep(40);
    }
    if (patch.effectColor && EFFECT_COLOR_SLOTS[patch.effectId] != null) {
      await writeEffectColorInner(transport, patch.effectId, patch.effectColor);
      await sleep(40);
    }
    const config = await readConfigInner(transport);
    const expectedConfig = patchConfig(config, patch);
    const effectOffset = 64 + 2 * patch.effectId;
    const checkedBytes = [17, 18, effectOffset, effectOffset + 1];
    if (patch.bottom) checkedBytes.push(26, 27, 28, 30);
    const matches = (candidate: Uint8Array) =>
      checkedBytes.every((index) => candidate[index] === expectedConfig[index]);

    // Some boards acknowledge the first config write but do not commit it. Send
    // the read-modify-write again when read-back does not match the requested
    // effect or bottom-light settings. Repeating an identical write is harmless
    // on firmware that already applied it.
    let base = config;
    let actual: Uint8Array | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      await writeConfigInner(transport, patchConfig(base, patch));
      await sleep(140);
      try {
        actual = await readConfigInner(transport);
      } catch {
        actual = null;
      }
      if (actual && matches(actual)) return actual;
      if (actual) base = actual;
      await sleep(120);
    }
    return actual ?? patchConfig(base, patch);
  });
}

export function describeConfig(config: Uint8Array): string {
  const state = parseConfig(config);
  const effect = EFFECTS.find((item) => item.id === state.effectId)?.name ?? `Effect ${state.effectId}`;
  return `${effect} · brightness ${state.brightness} · speed ${state.speed} · bottom ${
    BOTTOM_MODES[state.bottom.mode] ?? state.bottom.mode
  }`;
}
