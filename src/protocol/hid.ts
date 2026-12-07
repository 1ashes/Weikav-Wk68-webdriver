/**
 * WebHID transport for SinoWealth keyboards in the `CDevG5KB` family.
 *
 * Framing (shared with the Aula F75, confirmed on the WK68 by wk68-control):
 *   520-byte feature reports, report ID 6:
 *     [0]=06 [1]=cmd [2]=sub [3]=00 [4]=total [5]=index [6]=sizeLo [7]=sizeHi
 *     [8..519] = 512-byte chunk
 *   Reads use `cmd | 0x80`. Chrome's receiveFeatureReport() prepends the report ID.
 */

export const USAGE_PAGE = 0xff00;
export const USAGE = 0x01;
export const REPORT_ID = 6;
export const REPORT_LEN = 520;
export const CHUNK = 512;

export type LogDirection = 'tx' | 'rx' | 'info' | 'warn' | 'error';

export interface LogRecord {
  id: number;
  time: number;
  dir: LogDirection;
  label: string;
  hex?: string;
  bytes?: number;
}

export type LogSink = (entry: Omit<LogRecord, 'id' | 'time'>) => void;

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export function isWebHidSupported(): boolean {
  return typeof navigator !== 'undefined' && 'hid' in navigator;
}

export function hex(bytes: ArrayLike<number>, limit = bytes.length): string {
  const end = Math.min(limit, bytes.length);
  let out = '';
  for (let i = 0; i < end; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
    if (i !== end - 1) out += ' ';
  }
  if (end < bytes.length) out += ' …';
  return out;
}

export function hexCompact(bytes: ArrayLike<number>, limit = bytes.length): string {
  const end = Math.min(limit, bytes.length);
  let out = '';
  for (let i = 0; i < end; i++) out += bytes[i].toString(16).padStart(2, '0');
  if (end < bytes.length) out += '…';
  return out;
}

export function parseHex(text: string): Uint8Array {
  const clean = text.replace(/0x/gi, '').replace(/[^0-9a-f]/gi, '');
  if (clean.length % 2 !== 0) throw new Error('Hex string has an odd number of digits');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function reportBytes(report: HIDReportInfo): number {
  return (report.items ?? []).reduce((n, item) => n + item.reportSize * item.reportCount, 0) / 8;
}

function walkCollections(
  collections: HIDCollectionInfo[],
  visit: (collection: HIDCollectionInfo) => boolean,
): boolean {
  for (const collection of collections) {
    if (visit(collection)) return true;
    if (collection.children && walkCollections(collection.children, visit)) return true;
  }
  return false;
}

export function hasVendorCollection(device: HIDDevice): boolean {
  return walkCollections(
    device.collections ?? [],
    (collection) => collection.usagePage === USAGE_PAGE && collection.usage === USAGE,
  );
}

export function findFeatureReport(device: HIDDevice): HIDReportInfo | null {
  let found: HIDReportInfo | null = null;
  walkCollections(device.collections ?? [], (collection) => {
    for (const report of collection.featureReports ?? []) {
      if (reportBytes(report) >= REPORT_LEN - 1) {
        found = report;
        return true;
      }
    }
    return false;
  });
  return found;
}

/**
 * Ask the user to pick a vendor-defined HID device. The WK68 model handshake
 * verifies the protocol after selection, so this does not depend on USB IDs.
 */
export async function requestWk68Devices(): Promise<HIDDevice[]> {
  if (!isWebHidSupported()) throw new Error('WebHID is not available in this browser');
  return navigator.hid.requestDevice({ filters: [{ usagePage: USAGE_PAGE }] });
}

/** List previously authorized devices that expose the WK68 configuration interface. */
export async function getAuthorizedWk68Devices(): Promise<HIDDevice[]> {
  if (!isWebHidSupported()) return [];
  const devices = await navigator.hid.getDevices();
  return devices.filter((device) => hasVendorCollection(device) && findFeatureReport(device) !== null);
}

export interface OpenDeviceResult {
  device: HIDDevice;
  reportId: number;
}

/** Open the first interface that exposes the 520-byte vendor feature report. */
export async function openWk68Interface(devices: HIDDevice[]): Promise<OpenDeviceResult | null> {
  for (const device of devices) {
    if (!hasVendorCollection(device)) continue;
    let openedHere = false;
    try {
      if (!device.opened) {
        await device.open();
        openedHere = true;
      }
    } catch {
      continue;
    }
    const report = findFeatureReport(device);
    if (report) return { device, reportId: report.reportId || REPORT_ID };
    if (openedHere) await device.close().catch(() => {});
  }
  return null;
}

export function makeHeader(cmd: number, sub: number, total: number, index: number, size: number): Uint8Array {
  const packet = new Uint8Array(REPORT_LEN);
  packet[0] = REPORT_ID;
  packet[1] = cmd;
  packet[2] = sub;
  packet[3] = 0;
  packet[4] = total & 0xff;
  packet[5] = index & 0xff;
  packet[6] = size & 0xff;
  packet[7] = (size >> 8) & 0xff;
  return packet;
}

export function commandName(cmd: number): string {
  const base = cmd & 0x7f;
  const names: Record<number, string> = {
    0x03: 'KEYMAP',
    0x04: 'CONFIG',
    0x05: 'MACRO',
    0x06: 'COLOR',
    0x0a: 'COLOR_TABLE',
    0x82: 'MODEL',
    0x83: 'KEYMAP',
    0x84: 'CONFIG',
    0x85: 'MACRO',
    0x86: 'COLOR',
    0x8a: 'COLOR_TABLE',
  };
  return names[cmd] ?? names[base] ?? `CMD_${base.toString(16).toUpperCase()}`;
}

function describe(packet: Uint8Array): string {
  const cmd = packet[1];
  const sub = packet[2];
  const total = packet[4];
  const index = packet[5];
  const size = packet[6] | (packet[7] << 8);
  const chunk = total > 1 ? ` ${index + 1}/${total}` : '';
  return `${cmd & 0x80 ? 'READ ' : 'WRITE '}${commandName(cmd)} sub=${sub}${chunk} (${size} B)`;
}

export interface Transport {
  readonly kind: 'usb' | 'demo';
  readonly deviceName: string;
  readonly productName: string;
  exclusive<T>(fn: () => Promise<T>): Promise<T>;
  send(packet: Uint8Array): Promise<void>;
  receive(): Promise<Uint8Array>;
  readBlock(cmd: number, sub: number, size: number): Promise<Uint8Array>;
  writeBlock(cmd: number, sub: number, data: Uint8Array): Promise<void>;
  close(): Promise<void>;
  /** Full packet from the most recent successful receive. */
  readonly last: Uint8Array | null;
}

export class HidTransport implements Transport {
  readonly kind = 'usb' as const;
  readonly device: HIDDevice;
  readonly reportId: number;
  readonly productName: string;
  last: Uint8Array | null = null;

  private readonly log: LogSink;
  private readonly delay: number;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(device: HIDDevice, reportId: number, log: LogSink = () => {}, delay = 22) {
    this.device = device;
    this.reportId = reportId;
    this.log = log;
    this.delay = delay;
    this.productName = device.productName || 'Weikav keyboard';
  }

  get deviceName(): string {
    const name = this.device.productName || 'WK68';
    const serial = this.device.serialNumber ? ` · ${this.device.serialNumber}` : '';
    return `${name}${serial}`;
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
    const data = packet.length === REPORT_LEN ? packet.slice(1) : packet.slice();
    let lastError: unknown = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await sleep(this.delay);
        await this.device.sendFeatureReport(this.reportId, data);
        this.log({ dir: 'tx', label: describe(packet), hex: hex(packet, 24), bytes: packet.length });
        return;
      } catch (error) {
        lastError = error;
        this.log({
          dir: 'warn',
          label: `send attempt ${attempt} failed: ${(error as Error).message ?? error}`,
        });
        await sleep(40 * attempt);
      }
    }
    throw lastError instanceof Error ? lastError : new Error('sendFeatureReport failed');
  }

  async receive(): Promise<Uint8Array> {
    const view = await withTimeout(this.device.receiveFeatureReport(this.reportId), 2000, 'Timed out waiting for a feature report');
    const raw = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    const full = new Uint8Array(REPORT_LEN);
    if (raw[0] === REPORT_ID) {
      full.set(raw.subarray(0, Math.min(raw.length, REPORT_LEN)));
    } else {
      full[0] = REPORT_ID;
      full.set(raw.subarray(0, Math.min(raw.length, REPORT_LEN - 1)), 1);
    }
    this.last = full;
    this.log({ dir: 'rx', label: describe(full), hex: hex(full, 24), bytes: full.length });
    return full;
  }

  async readBlock(cmd: number, sub: number, size: number): Promise<Uint8Array> {
    const total = Math.max(1, Math.ceil(size / CHUNK));
    const out = new Uint8Array(size);
    for (let index = 0; index < total; index++) {
      const chunk = Math.min(CHUNK, size - index * CHUNK);
      await this.send(makeHeader(cmd | 0x80, sub, total, index, chunk));
      const response = await this.receive();
      out.set(response.subarray(8, 8 + chunk), index * CHUNK);
    }
    return out;
  }

  async writeBlock(cmd: number, sub: number, data: Uint8Array): Promise<void> {
    const total = Math.max(1, Math.ceil(data.length / CHUNK));
    for (let index = 0; index < total; index++) {
      const part = data.subarray(index * CHUNK, (index + 1) * CHUNK);
      const packet = makeHeader(cmd, sub, total, index, part.length);
      packet.set(part, 8);
      await this.send(packet);
    }
  }

  async close(): Promise<void> {
    try {
      if (this.device.opened) await this.device.close();
    } catch {
      /* already gone */
    }
  }
}
