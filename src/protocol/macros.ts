import { sleep, type Transport } from './hid';

export type MacroEventType = 'key' | 'mouse' | 'wheel';

export interface MacroEvent {
  type: MacroEventType;
  down: boolean;
  code: number;
  /** Delay in milliseconds attached to this event. */
  delay: number;
}

export interface Macro {
  name: string;
  events: MacroEvent[];
}

export interface MacroBuffer {
  size: number;
  data: Uint8Array;
  macros: Macro[];
}

const TYPE_TO_CODE: Record<MacroEventType, number> = { key: 1, mouse: 2, wheel: 5 };

function decodeBody(body: Uint8Array): Macro {
  if (body.length === 0) return { name: '', events: [] };
  const nameBytes = Math.min(body[0], Math.max(0, body.length - 1));
  let name = '';
  for (let i = 0; i + 1 < nameBytes; i += 2) {
    const code = body[1 + i] | (body[2 + i] << 8);
    if (code) name += String.fromCharCode(code);
  }
  const events: MacroEvent[] = [];
  let cursor = 1 + nameBytes;
  while (cursor + 4 <= body.length) {
    const b0 = body[cursor];
    const typeCode = (b0 >> 4) & 0x07;
    const type: MacroEventType = typeCode === 2 ? 'mouse' : typeCode === 5 ? 'wheel' : 'key';
    events.push({
      type,
      down: (b0 & 0x80) === 0,
      delay: ((b0 & 0x0f) << 16) | (body[cursor + 1] << 8) | body[cursor + 2],
      code: body[cursor + 3],
    });
    cursor += 4;
  }
  return { name, events };
}

export function parseMacroBuffer(buffer: Uint8Array): Macro[] {
  const macros: Macro[] = [];
  const entries = Math.min(64, Math.floor(buffer.length / 4));
  for (let i = 0; i < entries; i++) {
    const offset = i * 4;
    const addr = buffer[offset] | (buffer[offset + 1] << 8);
    const size = buffer[offset + 2] | (buffer[offset + 3] << 8);
    if ((addr === 0xffff && size === 0xffff) || (addr === 0 && size === 0)) break;
    if (addr < 4 || size < 1 || addr + size > buffer.length) break;
    macros.push(decodeBody(buffer.subarray(addr, addr + size)));
  }
  return macros;
}

function encodeBody(macro: Macro): Uint8Array {
  const name = Array.from(macro.name.slice(0, 60));
  const nameBytes: number[] = [];
  for (const char of name) {
    const code = char.charCodeAt(0);
    nameBytes.push(code & 0xff, (code >> 8) & 0xff);
  }
  const events: number[] = [];
  for (const event of macro.events) {
    const delay = Math.min(0xfffff, Math.max(0, Math.round(event.delay)));
    const typeCode = TYPE_TO_CODE[event.type] ?? 1;
    events.push(
      (typeCode << 4) | ((delay >> 16) & 0x0f) | (event.down ? 0 : 0x80),
      (delay >> 8) & 0xff,
      delay & 0xff,
      event.code & 0xff,
    );
  }
  return Uint8Array.from([nameBytes.length, ...nameBytes, ...events]);
}

export function encodeMacroBuffer(macros: Macro[], size = 1024): Uint8Array {
  const bodies = macros.map(encodeBody);
  const table = macros.length * 4;
  const total = table + bodies.reduce((n, body) => n + body.length, 0);
  if (total > size) {
    throw new Error(`Macro data needs ${total} bytes, which exceeds the ${size}-byte buffer — delete or shorten a macro`);
  }
  // Write a full block with zeroed unused space so stale macro bodies from an
  // earlier buffer cannot be picked up after the last table entry.
  const out = new Uint8Array(size);
  let addr = table;
  bodies.forEach((body, index) => {
    out[index * 4] = addr & 0xff;
    out[index * 4 + 1] = (addr >> 8) & 0xff;
    out[index * 4 + 2] = body.length & 0xff;
    out[index * 4 + 3] = (body.length >> 8) & 0xff;
    out.set(body, addr);
    addr += body.length;
  });
  return out;
}

export function readMacros(transport: Transport): Promise<MacroBuffer> {
  return transport.exclusive(async () => {
    let lastError: unknown = null;
    for (const size of [1024, 512, 2048]) {
      try {
        const data = await transport.readBlock(0x05, 0, size);
        const macros = parseMacroBuffer(data);
        if (macros.length > 0) return { size, data, macros };
        if (size === 1024) return { size, data, macros };
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError instanceof Error ? lastError : new Error('Could not read the macro buffer');
  });
}

export function writeMacros(transport: Transport, macros: Macro[], size = 1024): Promise<Uint8Array> {
  return transport.exclusive(async () => {
    const data = encodeMacroBuffer(macros, size);
    await transport.writeBlock(0x05, 0, data);
    await sleep(100);
    return data;
  });
}

export function macroSummary(macro: Macro): string {
  if (macro.events.length === 0) return 'Empty macro';
  const keys = macro.events.filter((event) => event.type === 'key').length;
  const clicks = macro.events.filter((event) => event.type !== 'key').length;
  return `${keys} key event${keys === 1 ? '' : 's'}${clicks ? ` · ${clicks} mouse/wheel` : ''}`;
}

export function macroEventLabel(event: MacroEvent): string {
  if (event.type === 'mouse') {
    const names: Record<number, string> = { 1: 'Left', 2: 'Right', 4: 'Middle' };
    return `${names[event.code] ?? `Mouse ${event.code}`} ${event.down ? 'down' : 'up'}`;
  }
  if (event.type === 'wheel') return `Wheel ${event.code}${event.down ? ' down' : ' up'}`;
  return `${event.down ? 'Press' : 'Release'} code ${event.code}`;
}
