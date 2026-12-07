import { REPORT_LEN, makeHeader, type LogSink, type Transport } from './hid';
import { CONFIG_SIZE, CONFIG_SIGNATURE_AT } from './wk68';
import { defaultMatrix } from './keymap';
import { encodeMacroBuffer, type Macro } from './macros';
import { LED_COUNT } from './layout';

/**
 * In-memory keyboard used by the demo mode. It answers the same commands as a
 * real WK68 so the entire UI can be explored without hardware.
 */
export class MockTransport implements Transport {
  readonly kind = 'demo' as const;
  readonly productName = 'WK68 (demo)';
  readonly deviceName = 'WK68 · demo mode';
  last: Uint8Array | null = null;

  private readonly log: LogSink;
  private chain: Promise<unknown> = Promise.resolve();
  private response: Uint8Array | null = null;
  private config: Uint8Array;
  private perKey: Uint8Array;
  private colorTable: Uint8Array;
  private keymaps: Record<number, Uint8Array>;
  private macros: Macro[];
  private macroData: Uint8Array;

  constructor(log: LogSink = () => {}) {
    this.log = log;
    this.config = new Uint8Array(CONFIG_SIZE);
    this.config[17] = 0;
    this.config[18] = 1;
    this.config[26] = 3;
    this.config[27] = 6;
    this.config[28] = 4;
    this.config[29] = 0;
    this.config[30] = 0;
    for (let effect = 0; effect <= 21; effect++) {
      const offset = 64 + 2 * effect;
      if (offset + 1 < CONFIG_SIGNATURE_AT) {
        this.config[offset] = 4;
        this.config[offset + 1] = 0;
      }
    }
    this.config[CONFIG_SIGNATURE_AT] = 0x5a;
    this.config[CONFIG_SIGNATURE_AT + 1] = 0xa5;

    this.perKey = new Uint8Array(LED_COUNT * 3);
    this.colorTable = new Uint8Array(512);
    for (let slot = 0; slot <= 16; slot++) {
      const offset = 21 * (slot + 1);
      this.colorTable.set([0xf4, 0xe8, 0xd8], offset);
    }
    this.colorTable[506] = 0x5a;
    this.colorTable[507] = 0xa5;
    for (let led = 0; led < LED_COUNT; led++) {
      const hue = (led / LED_COUNT) * 300;
      const [r, g, b] = hslToRgb(hue, 0.75, 0.55);
      this.perKey[led * 3] = r;
      this.perKey[led * 3 + 1] = g;
      this.perKey[led * 3 + 2] = b;
    }

    const base = defaultMatrix(LED_COUNT);
    const fn = defaultMatrix(LED_COUNT);
    // Add a few media keys to the Fn layer so it looks realistic.
    const fnMedia: Array<[number, number]> = [
      [8, 0x00e9],
      [14, 0x00ea],
      [20, 0x00e2],
      [32, 0x00cd],
      [38, 0x00b6],
      [44, 0x00b5],
    ];
    for (const [index, usage] of fnMedia) {
      fn.set([0x02, 0x00, (usage >> 8) & 0xff, usage & 0xff], index * 4);
    }
    this.keymaps = { 0: base, 1: fn };

    this.macros = [
      {
        name: 'Demo macro',
        events: [
          { type: 'key', down: true, code: 0x0b, delay: 40 },
          { type: 'key', down: false, code: 0x0b, delay: 40 },
          { type: 'key', down: true, code: 0x08, delay: 40 },
          { type: 'key', down: false, code: 0x08, delay: 80 },
          { type: 'key', down: true, code: 0x0f, delay: 40 },
          { type: 'key', down: false, code: 0x0f, delay: 40 },
        ],
      },
    ];
    this.macroData = encodeMacroBuffer(this.macros);
  }

  exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async send(packet: Uint8Array): Promise<void> {
    await delay(12);
    const command = packet[1];
    this.log({ dir: 'tx', label: `demo → cmd 0x${command.toString(16)}`, bytes: packet.length });
    if (command === 0x82) {
      const response = new Uint8Array(REPORT_LEN);
      response.set([0x06, 0x82, 0x01, 0x00, 0x01, 0x00, 0x06], 0);
      response[12] = 0x01;
      response[13] = 0xca;
      this.response = response;
    } else if (command === 0x84) {
      const response = new Uint8Array(REPORT_LEN);
      response.set(this.config, 0);
      response[0] = 0x06;
      response[1] = 0x84;
      this.response = response;
    } else if (command === 0x04) {
      this.config.set(packet.subarray(0, CONFIG_SIZE));
      this.response = Uint8Array.from(packet);
    } else if (command === 0x0a) {
      const [r, g, b] = [packet[29], packet[30], packet[31]];
      for (let led = 0; led < LED_COUNT; led++) {
        this.perKey[led * 3] = r;
        this.perKey[led * 3 + 1] = g;
        this.perKey[led * 3 + 2] = b;
      }
      this.response = Uint8Array.from(packet);
    } else if (command === 0x06) {
      for (let led = 0; led < LED_COUNT; led++) {
        this.perKey[led * 3] = packet[8 + led];
        this.perKey[led * 3 + 1] = packet[134 + led];
        this.perKey[led * 3 + 2] = packet[260 + led];
      }
      this.response = Uint8Array.from(packet);
    } else if (command & 0x80) {
      const base = command & 0x7f;
      const sub = packet[2];
      const index = packet[5];
      const size = packet[6] | (packet[7] << 8);
      const source = this.readSource(base, sub, size);
      const chunk = Math.min(512, Math.max(0, size - index * 512));
      const response = new Uint8Array(REPORT_LEN);
      response.set(packet.subarray(0, 8));
      response.set(source.subarray(index * 512, index * 512 + chunk), 8);
      this.response = response;
    } else {
      this.response = Uint8Array.from(packet);
    }
  }

  private readSource(cmd: number, sub: number, size: number): Uint8Array {
    const out = new Uint8Array(size);
    if (cmd === 0x03) {
      const entries = this.keymaps[sub] ?? this.keymaps[0];
      out.set(entries.subarray(0, Math.min(size, entries.length)));
      if (entries.length + 4 <= size) {
        out[entries.length + 2] = 0x5a;
        out[entries.length + 3] = 0xa5;
      }
    } else if (cmd === 0x05) {
      out.set(this.macroData.subarray(0, Math.min(size, this.macroData.length)));
    } else if (cmd === 0x06) {
      for (let led = 0; led < LED_COUNT; led++) {
        if (led < size) out[led] = this.perKey[led * 3];
        if (126 + led < size) out[126 + led] = this.perKey[led * 3 + 1];
        if (252 + led < size) out[252 + led] = this.perKey[led * 3 + 2];
      }
    } else if (cmd === 0x0a) {
      out.set(this.colorTable.subarray(0, Math.min(size, this.colorTable.length)));
    }
    return out;
  }

  async receive(): Promise<Uint8Array> {
    await delay(8);
    const response = this.response ?? new Uint8Array(REPORT_LEN);
    this.response = null;
    this.last = response;
    this.log({ dir: 'rx', label: 'demo ← response', bytes: response.length });
    return response;
  }

  async readBlock(cmd: number, sub: number, size: number): Promise<Uint8Array> {
    await delay(15);
    const out = this.readSource(cmd & 0x7f, sub, size);
    const header = makeHeader(cmd | 0x80, sub, 1, 0, Math.min(size, 512));
    header.set(out.subarray(0, 512), 8);
    header[1] = cmd | 0x80;
    this.last = header;
    this.log({ dir: 'rx', label: `demo ← ${size} B block`, bytes: size });
    return out;
  }

  async writeBlock(cmd: number, sub: number, data: Uint8Array): Promise<void> {
    await delay(15);
    this.log({ dir: 'tx', label: `demo → ${data.length} B block`, bytes: data.length });
    if (cmd === 0x03) {
      const entries = data.length >= 8 ? data.subarray(0, data.length - 4) : data;
      this.keymaps[sub] = Uint8Array.from(entries);
    } else if (cmd === 0x05) this.macroData = Uint8Array.from(data);
    else if (cmd === 0x0a) this.colorTable.set(data.subarray(0, this.colorTable.length));
    else if (cmd === 0x06) {
      for (let led = 0; led < LED_COUNT; led++) {
        this.perKey[led * 3] = data[led] ?? 0;
        this.perKey[led * 3 + 1] = data[126 + led] ?? 0;
        this.perKey[led * 3 + 2] = data[252 + led] ?? 0;
      }
    }
  }

  async close(): Promise<void> {
    /* nothing to close */
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (h % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0;
  let g = 0;
  let b = 0;
  if (hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = l - c / 2;
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}
