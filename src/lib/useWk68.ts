import { useCallback, useEffect, useRef, useState } from 'react';
import {
  HidTransport,
  getAuthorizedWk68Devices,
  isWebHidSupported,
  makeHeader,
  openWk68Interface,
  requestWk68Devices,
  sleep,
  type LogRecord,
  type Transport,
} from '../protocol/hid';
import { MockTransport } from '../protocol/mock';
import {
  applyLighting as applyLightingOp,
  CONFIG_SIZE,
  CONFIG_SIGNATURE_AT,
  EFFECTS,
  parseConfig,
  queryModel,
  readEffectColors,
  readConfig,
  readPerKeyColors,
  writeConfig as writeConfigOp,
  writePerKeyColors as writePerKeyOp,
  type LightingPatch,
  type ModelInfo,
  type Rgb,
  type WkConfigState,
} from '../protocol/wk68';
import {
  decodeEntry,
  patchEntry,
  readKeymap,
  writeKeymap,
  type Binding,
  type KeymapData,
} from '../protocol/keymap';
import {
  readMacros,
  writeMacros,
  type Macro,
  type MacroBuffer,
} from '../protocol/macros';

export type DeviceStatus = 'disconnected' | 'connecting' | 'connected' | 'demo';

const DEVICE_CACHE_KEY = 'wk68-web:device-cache:v1';

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'error';
  message: string;
}

export interface KeymapState {
  base: KeymapData | null;
  fn: KeymapData | null;
}

const LAYERS = ['base', 'fn'] as const;
export type LayerName = (typeof LAYERS)[number];

export const layerKey = (layer: number): LayerName => (layer === 1 ? 'fn' : 'base');

export interface LightingTestStep {
  label: string;
  status: 'ok' | 'warn' | 'fail';
  detail: string;
}

export interface LightingTestResult {
  testEffectId: number;
  originalEffectId: number;
  before: Uint8Array;
  after: Uint8Array | null;
  applied: boolean;
  error: string | null;
  steps: LightingTestStep[];
}

export interface Session {
  supported: boolean;
  status: DeviceStatus;
  model: ModelInfo | null;
  deviceName: string;
  error: string | null;
  lightingWarning: string | null;
  log: LogRecord[];
  toasts: Toast[];
  clearLog: () => void;
  dismissToast: (id: number) => void;
  notify: (message: string, kind?: Toast['kind']) => void;
  connect: () => Promise<void>;
  connectDemo: () => void;
  disconnect: () => Promise<void>;
  config: Uint8Array | null;
  configState: WkConfigState | null;
  effectColors: Record<number, Rgb>;
  refreshConfig: () => Promise<Uint8Array | null>;
  perKey: Uint8Array | null;
  refreshPerKey: () => Promise<Uint8Array | null>;
  writePerKey: (colors: Uint8Array) => Promise<void>;
  applyLighting: (patch: LightingPatch, options?: { quiet?: boolean }) => Promise<Uint8Array | null>;
  lightingSelfTest: (testEffectId: number) => Promise<LightingTestResult>;
  keymaps: KeymapState;
  keymapDirty: Record<LayerName, boolean>;
  readKeymapLayer: (layer: number) => Promise<KeymapData | null>;
  setKeymapEntry: (layer: number, index: number, binding: Binding) => void;
  setKeymapData: (layer: number, data: Uint8Array) => void;
  applyKeymap: (layer: number) => Promise<void>;
  writeKeymapData: (layer: number, data: Uint8Array) => Promise<void>;
  macros: Macro[];
  macroBuffer: MacroBuffer | null;
  macrosDirty: boolean;
  setMacros: (macros: Macro[]) => void;
  removeMacro: (index: number) => void;
  refreshMacros: () => Promise<MacroBuffer | null>;
  applyMacros: () => Promise<void>;
  probeRead: (cmd: number, sub: number, size: number) => Promise<Uint8Array[]>;
  probeWrite: (cmd: number, sub: number, data: Uint8Array) => Promise<void>;
  writeConfigBytes: (config: Uint8Array) => Promise<void>;
}

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const effectName = (id: number): string =>
  EFFECTS.find((effect) => effect.id === id)?.name ?? `Effect ${id}`;

function loadCachedConfig(): Uint8Array | null {
  try {
    const raw = window.localStorage.getItem(DEVICE_CACHE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const values = (parsed as Record<string, unknown>).config;
    if (
      !Array.isArray(values) ||
      values.length !== CONFIG_SIZE ||
      !values.every((value) => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 255)
    ) {
      return null;
    }
    const config = Uint8Array.from(values);
    return config[CONFIG_SIGNATURE_AT] === 0x5a && config[CONFIG_SIGNATURE_AT + 1] === 0xa5
      ? config
      : null;
  } catch {
    return null;
  }
}

export function useWk68(): Session {
  const [status, setStatus] = useState<DeviceStatus>('disconnected');
  const [model, setModel] = useState<ModelInfo | null>(null);
  const [deviceName, setDeviceName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [lightingWarning, setLightingWarning] = useState<string | null>(null);
  const [log, setLog] = useState<LogRecord[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [config, setConfig] = useState<Uint8Array | null>(loadCachedConfig);
  const [deviceConfigVerified, setDeviceConfigVerified] = useState(false);
  const [effectColors, setEffectColors] = useState<Record<number, Rgb>>({});
  const [perKey, setPerKey] = useState<Uint8Array | null>(null);
  const [keymaps, setKeymaps] = useState<KeymapState>({ base: null, fn: null });
  const [keymapDirty, setKeymapDirty] = useState<Record<LayerName, boolean>>({ base: false, fn: false });
  const [macros, setMacrosState] = useState<Macro[]>([]);
  const [macroBuffer, setMacroBuffer] = useState<MacroBuffer | null>(null);
  const [macrosDirty, setMacrosDirty] = useState(false);

  const transportRef = useRef<Transport | null>(null);
  const logId = useRef(0);
  const toastId = useRef(0);
  const autoConnectAttempted = useRef(false);
  const manualConnectRequested = useRef(false);
  const cacheWriteErrorShown = useRef(false);

  const pushLog = useCallback((entry: Omit<LogRecord, 'id' | 'time'>) => {
    setLog((previous) => {
      const next = [...previous, { id: ++logId.current, time: Date.now(), ...entry }];
      return next.length > 500 ? next.slice(next.length - 500) : next;
    });
  }, []);

  const notify = useCallback((message: string, kind: Toast['kind'] = 'info') => {
    const id = ++toastId.current;
    setToasts((previous) => [...previous, { id, kind, message }]);
    window.setTimeout(() => {
      setToasts((previous) => previous.filter((toast) => toast.id !== id));
    }, kind === 'error' ? 7000 : 4000);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((previous) => previous.filter((toast) => toast.id !== id));
  }, []);

  const clearLog = useCallback(() => setLog([]), []);

  const requireTransport = useCallback((): Transport => {
    const transport = transportRef.current;
    if (!transport) throw new Error('Not connected to a keyboard');
    if (!model?.supported) throw new Error('Keyboard model is not verified; writes are disabled');
    return transport;
  }, [model]);

  const bootstrap = useCallback(
    async (transport: Transport) => {
      try {
        const nextConfig = await readConfig(transport);
        setConfig(nextConfig);
        setDeviceConfigVerified(true);
      } catch (caught) {
        pushLog({ dir: 'warn', label: `Initial config read failed: ${errorMessage(caught)}` });
      }
      try {
        const colors = await readPerKeyColors(transport);
        setPerKey(colors);
      } catch (caught) {
        pushLog({ dir: 'warn', label: `Per-key read unavailable: ${errorMessage(caught)}` });
      }
      for (const layer of [0, 1]) {
        try {
          const data = await readKeymap(transport, layer);
          setKeymaps((previous) => ({ ...previous, [layerKey(layer)]: data }));
        } catch (caught) {
          pushLog({ dir: 'warn', label: `Layer ${layer} keymap read failed: ${errorMessage(caught)}` });
        }
      }
      try {
        const buffer = await readMacros(transport);
        setMacroBuffer(buffer);
        setMacrosState(buffer.macros);
      } catch (caught) {
        pushLog({ dir: 'warn', label: `Macro read failed: ${errorMessage(caught)}` });
      }
      try {
        setEffectColors(await readEffectColors(transport));
      } catch (caught) {
        pushLog({ dir: 'warn', label: `Effect colour table read failed: ${errorMessage(caught)}` });
      }
    },
    [pushLog],
  );

  const resetSessionState = useCallback(() => {
    setModel(null);
    setDeviceName('');
    setConfig(null);
    setDeviceConfigVerified(false);
    setEffectColors({});
    setPerKey(null);
    setKeymaps({ base: null, fn: null });
    setKeymapDirty({ base: false, fn: false });
    setMacrosState([]);
    setMacroBuffer(null);
    setMacrosDirty(false);
    setLightingWarning(null);
  }, []);

  const connectDevices = useCallback(
    async (devices: HIDDevice[], automatic = false) => {
      const opened = await openWk68Interface(devices);
      if (!opened) {
        throw new Error(
          'The selected keyboard or receiver does not expose the 520-byte vendor HID configuration interface. If the receiver only exposes a standard keyboard interface, connect the WK68 by USB-C.',
        );
      }
      const transport = new HidTransport(opened.device, opened.reportId, pushLog);
      let info: ModelInfo;
      try {
        info = await queryModel(transport);
      } catch (caught) {
        await transport.close();
        throw caught;
      }
      if (!info.supported) {
        await transport.close();
        throw new Error(
          `Model check failed: the selected device reported ${info.signature}, but the WK68 must report 01 CA. Writes are disabled.`,
        );
      }
      transportRef.current = transport;
      setModel(info);
      setDeviceName(transport.deviceName);
      setStatus('connected');
      notify(`${automatic ? 'Reconnected automatically to' : 'Connected to'} ${info.name}`, 'success');
      await bootstrap(transport);
    },
    [bootstrap, notify, pushLog],
  );

  const connect = useCallback(async () => {
    manualConnectRequested.current = true;
    setError(null);
    setStatus('connecting');
    try {
      const devices = await requestWk68Devices();
      if (!devices.length) {
        setStatus('disconnected');
        return;
      }
      await connectDevices(devices);
    } catch (caught) {
      const message = errorMessage(caught);
      setError(message);
      setStatus('disconnected');
      notify(message, 'error');
      pushLog({ dir: 'error', label: message });
    }
  }, [connectDevices, notify, pushLog]);

  useEffect(() => {
    if (!isWebHidSupported() || autoConnectAttempted.current) return;
    autoConnectAttempted.current = true;
    void (async () => {
      try {
        const devices = await getAuthorizedWk68Devices();
        if (manualConnectRequested.current || devices.length === 0) return;
        if (devices.length > 1) {
          setError('Multiple authorized configuration devices were found. Choose Connect to select the WK68.');
          return;
        }
        setError(null);
        setStatus('connecting');
        await connectDevices(devices, true);
      } catch (caught) {
        if (manualConnectRequested.current) return;
        const message = `Automatic reconnection failed: ${errorMessage(caught)}. Choose Connect to retry.`;
        setError(message);
        setStatus('disconnected');
        pushLog({ dir: 'error', label: message });
      }
    })();
  }, [connectDevices, pushLog]);

  const connectDemo = useCallback(() => {
    manualConnectRequested.current = true;
    void (async () => {
      setError(null);
      const transport = new MockTransport(pushLog);
      transportRef.current = transport;
      setModel({
        a: 0x01,
        b: 0xca,
        signature: '01 CA',
        name: 'Weikav WK68',
        supported: true,
      });
      setDeviceName(transport.deviceName);
      setStatus('demo');
      notify('Demo mode — changes are only simulated', 'info');
      await bootstrap(transport);
    })();
  }, [bootstrap, notify, pushLog]);

  const disconnect = useCallback(async () => {
    const transport = transportRef.current;
    transportRef.current = null;
    if (transport) await transport.close();
    resetSessionState();
    setStatus('disconnected');
    setError(null);
  }, [resetSessionState]);

  const refreshConfig = useCallback(async (): Promise<Uint8Array | null> => {
    const transport = requireTransport();
    try {
      const next = await readConfig(transport);
      setConfig(next);
      setDeviceConfigVerified(true);
      return next;
    } catch (caught) {
      notify(errorMessage(caught), 'error');
      return null;
    }
  }, [notify, requireTransport]);

  const refreshPerKey = useCallback(async (): Promise<Uint8Array | null> => {
    const transport = requireTransport();
    try {
      const colors = await readPerKeyColors(transport);
      setPerKey(colors);
      return colors;
    } catch (caught) {
      notify(errorMessage(caught), 'error');
      return null;
    }
  }, [notify, requireTransport]);

  const writePerKey = useCallback(
    async (colors: Uint8Array) => {
      const transport = requireTransport();
      try {
        await writePerKeyOp(transport, colors);
        setPerKey(Uint8Array.from(colors));
        notify('Per-key colours written', 'success');
      } catch (caught) {
        notify(errorMessage(caught), 'error');
        pushLog({ dir: 'error', label: errorMessage(caught) });
        throw caught;
      }
    },
    [notify, pushLog, requireTransport],
  );

  const applyLighting = useCallback(
    async (patch: LightingPatch, options?: { quiet?: boolean }): Promise<Uint8Array | null> => {
      const transport = requireTransport();
      try {
        const actual = await applyLightingOp(transport, patch);
        setConfig(actual);
        setDeviceConfigVerified(true);
        if (patch.effectColor && patch.effectId !== 0 && patch.effectId !== 21) {
          setEffectColors((previous) => ({ ...previous, [patch.effectId]: patch.effectColor! }));
        }
        if (patch.perKey) setPerKey(Uint8Array.from(patch.perKey));
        const actualConfig = parseConfig(actual);
        const mismatches: string[] = [];
        if (actualConfig.effectId !== patch.effectId) {
          mismatches.push(
            `effect (requested ${effectName(patch.effectId)}, read ${effectName(actualConfig.effectId)})`,
          );
        }
        if (actualConfig.customPerKey !== (patch.effectId === 21)) {
          mismatches.push('custom per-key mode');
        }
        if (actualConfig.brightness !== patch.brightness) {
          mismatches.push(`brightness (requested ${patch.brightness}/4, read ${actualConfig.brightness}/4)`);
        }
        if (actualConfig.speed !== patch.speed) {
          mismatches.push(`effect speed (requested ${patch.speed}/4, read ${actualConfig.speed}/4)`);
        }
        if (patch.bottom) {
          if (actualConfig.bottom.mode !== patch.bottom.mode) {
            mismatches.push(`bottom-light mode (requested ${patch.bottom.mode}, read ${actualConfig.bottom.mode})`);
          }
          if (actualConfig.bottom.color !== patch.bottom.color) {
            mismatches.push(`bottom-light colour (requested ${patch.bottom.color}, read ${actualConfig.bottom.color})`);
          }
          if (actualConfig.bottom.brightness !== patch.bottom.brightness) {
            mismatches.push(
              `bottom-light brightness (requested ${patch.bottom.brightness}/4, read ${actualConfig.bottom.brightness}/4)`,
            );
          }
          if (actualConfig.bottom.multicolor !== patch.bottom.multicolor) {
            mismatches.push('bottom-light multicolour setting');
          }
        }
        if (mismatches.length > 0) {
          const message =
            `The keyboard did not save ${mismatches.join('; ')}. The config was sent, but read-back did not match. ` +
            'Check that the keyboard is connected through USB or a compatible 2.4 GHz receiver and that the vendor app is closed, then retry.';
          setLightingWarning(message);
          pushLog({ dir: 'warn', label: message });
          notify(message, 'error');
        } else {
          setLightingWarning(null);
          if (!options?.quiet) notify('Lighting applied', 'success');
        }
        return actual;
      } catch (caught) {
        notify(errorMessage(caught), 'error');
        pushLog({ dir: 'error', label: errorMessage(caught) });
        throw caught;
      }
    },
    [notify, pushLog, requireTransport],
  );

  /**
   * Guided hardware check: write a known effect, read it back, then restore the
   * effect the keyboard had before. The step list is shown in Backup & tools so
   * "the buttons do nothing" becomes either a transport error, a firmware that
   * ignores config writes, or a successful write with the LEDs off.
   */
  const lightingSelfTest = useCallback(
    async (testEffectId: number): Promise<LightingTestResult> => {
      const transport = requireTransport();
      const steps: LightingTestStep[] = [];

      const before = await readConfig(transport);
      setConfig(before);
      setDeviceConfigVerified(true);
      const originalEffectId = before[18] ?? 1;
      const slot = 64 + 2 * originalEffectId;
      const originalBrightness = before[slot] || 4;
      const originalSpeed = ((before[slot + 1] ?? 0) >> 4) & 0x0f;
      // Use the test effect's own stored slot so the test does not rewrite the
      // brightness/speed that effect normally uses.
      const testSlot = 64 + 2 * testEffectId;
      const testBrightness = before[testSlot] || 4;
      const testSpeed = ((before[testSlot + 1] ?? 0) >> 4) & 0x0f;
      steps.push({
        label: 'Read config',
        status: 'ok',
        detail: `byte 18 = ${originalEffectId} (${effectName(originalEffectId)})`,
      });

      let after: Uint8Array | null = null;
      let error: string | null = null;
      try {
        after = await applyLightingOp(transport, { effectId: testEffectId, brightness: testBrightness, speed: testSpeed });
        steps.push({
          label: 'Write test effect',
          status: 'ok',
          detail: `sent ${effectName(testEffectId)} with cmd 0x04 (136 bytes)`,
        });
      } catch (caught) {
        error = errorMessage(caught);
        steps.push({ label: 'Write test effect', status: 'fail', detail: error });
      }

      let applied = false;
      if (after) {
        setConfig(after);
        setDeviceConfigVerified(true);
        applied = after[18] === (testEffectId & 0xff);
        steps.push({
          label: 'Read back config',
          status: applied ? 'ok' : 'fail',
          detail: applied
            ? `keyboard reports ${effectName(after[18])} — the write was accepted`
            : `keyboard still reports ${effectName(after[18])} (byte 18 = ${after[18]}) — the write was ignored`,
        });
      }

      try {
        const restored = await applyLightingOp(transport, {
          effectId: originalEffectId,
          brightness: originalBrightness,
          speed: originalSpeed,
        });
        setConfig(restored);
        setDeviceConfigVerified(true);
        const ok = restored[18] === originalEffectId;
        steps.push({
          label: 'Restore original effect',
          status: ok ? 'ok' : 'warn',
          detail: ok
            ? `restored ${effectName(originalEffectId)}`
            : `keyboard reports ${effectName(restored[18])} instead of ${effectName(originalEffectId)}`,
        });
      } catch (caught) {
        steps.push({
          label: 'Restore original effect',
          status: 'warn',
          detail: `could not restore automatically: ${errorMessage(caught)}`,
        });
      }

      setLightingWarning(null);
      pushLog({
        dir: applied ? 'info' : 'warn',
        label: `Lighting self-test: ${applied ? 'write accepted' : 'write not reflected'} (${effectName(
          testEffectId,
        )})`,
      });
      notify(
        applied
          ? 'Self-test finished: the keyboard accepted the lighting write'
          : 'Self-test finished: the keyboard did not reflect the lighting write',
        applied ? 'success' : 'error',
      );

      return { testEffectId, originalEffectId, before, after, applied, error, steps };
    },
    [notify, pushLog, requireTransport],
  );

  const readKeymapLayer = useCallback(
    async (layer: number): Promise<KeymapData | null> => {
      const transport = requireTransport();
      try {
        const data = await readKeymap(transport, layer);
        setKeymaps((previous) => ({ ...previous, [layerKey(layer)]: data }));
        setKeymapDirty((previous) => ({ ...previous, [layerKey(layer)]: false }));
        return data;
      } catch (caught) {
        notify(errorMessage(caught), 'error');
        return null;
      }
    },
    [notify, requireTransport],
  );

  const setKeymapEntry = useCallback((layer: number, index: number, binding: Binding) => {
    setKeymaps((previous) => {
      const key = layerKey(layer);
      const current = previous[key];
      if (!current) return previous;
      try {
        return { ...previous, [key]: { ...current, data: patchEntry(current.data, index, binding) } };
      } catch {
        return previous;
      }
    });
    setKeymapDirty((previous) => ({ ...previous, [layerKey(layer)]: true }));
  }, []);

  const setKeymapData = useCallback((layer: number, data: Uint8Array) => {
    setKeymaps((previous) => {
      const key = layerKey(layer);
      const current = previous[key];
      if (!current) return previous;
      return { ...previous, [key]: { ...current, data, size: data.length, count: data.length / 4 } };
    });
    setKeymapDirty((previous) => ({ ...previous, [layerKey(layer)]: true }));
  }, []);

  const applyKeymap = useCallback(
    async (layer: number) => {
      const transport = requireTransport();
      const key = layerKey(layer);
      const current = keymaps[key];
      if (!current) throw new Error(`No ${key} keymap loaded`);
      try {
        await writeKeymap(transport, layer, current.data);
        setKeymapDirty((previous) => ({ ...previous, [key]: false }));
        notify(`${key === 'base' ? 'Base' : 'Fn'} layer written`, 'success');
      } catch (caught) {
        notify(errorMessage(caught), 'error');
        pushLog({ dir: 'error', label: errorMessage(caught) });
        throw caught;
      }
    },
    [keymaps, notify, pushLog, requireTransport],
  );

  const writeKeymapData = useCallback(
    async (layer: number, data: Uint8Array) => {
      const transport = requireTransport();
      try {
        await writeKeymap(transport, layer, data);
        setKeymaps((previous) => ({
          ...previous,
          [layerKey(layer)]: {
            layer,
            size: data.length,
            count: data.length / 4,
            data: Uint8Array.from(data),
          },
        }));
        setKeymapDirty((previous) => ({ ...previous, [layerKey(layer)]: false }));
        notify(`Layer ${layer} restored`, 'success');
      } catch (caught) {
        notify(errorMessage(caught), 'error');
        pushLog({ dir: 'error', label: errorMessage(caught) });
        throw caught;
      }
    },
    [notify, pushLog, requireTransport],
  );

  const setMacros = useCallback((next: Macro[]) => {
    setMacrosState(next);
    setMacrosDirty(true);
  }, []);

  const removeMacro = useCallback((index: number) => {
    setMacrosState((previous) => {
      const next = previous.filter((_, macroIndex) => macroIndex !== index);
      setMacrosDirty(true);

      setKeymaps((current) => {
        const nextKeymaps = { ...current };
        for (const key of LAYERS) {
          const km = current[key];
          if (!km) continue;
          const data = Uint8Array.from(km.data);
          for (let offset = 0; offset + 4 <= data.length; offset += 4) {
            const binding = decodeEntry(data, offset);
            if (binding.type !== 'macro') continue;
            if (binding.index === index) {
              data.set([0, 0, 0, 0], offset);
            } else if (binding.index > index) {
              data.set([0x03, binding.mode === 'hold' ? 0x02 : binding.mode === 'untilAny' ? 0x04 : 0x01,
                binding.mode === 'repeat' ? binding.count : 1, binding.index - 1], offset);
            }
          }
          nextKeymaps[key] = { ...km, data };
        }
        return nextKeymaps;
      });
      setKeymapDirty({ base: true, fn: true });
      return next;
    });
  }, []);

  const refreshMacros = useCallback(async (): Promise<MacroBuffer | null> => {
    const transport = requireTransport();
    try {
      const buffer = await readMacros(transport);
      setMacroBuffer(buffer);
      setMacrosState(buffer.macros);
      setMacrosDirty(false);
      return buffer;
    } catch (caught) {
      notify(errorMessage(caught), 'error');
      return null;
    }
  }, [notify, requireTransport]);

  const applyMacros = useCallback(async () => {
    const transport = requireTransport();
    try {
      const data = await writeMacros(transport, macros, macroBuffer?.size ?? 1024);
      setMacroBuffer({ size: data.length, data, macros });
      setMacrosDirty(false);
      notify('Macro buffer written', 'success');
    } catch (caught) {
      notify(errorMessage(caught), 'error');
      pushLog({ dir: 'error', label: errorMessage(caught) });
      throw caught;
    }
  }, [macroBuffer, macros, notify, pushLog, requireTransport]);

  const probeRead = useCallback(
    async (cmd: number, sub: number, size: number) => {
      const transport = requireTransport();
      return transport.exclusive(async () => {
        const total = Math.max(1, Math.ceil(size / 512));
        const packets: Uint8Array[] = [];
        for (let index = 0; index < total; index++) {
          const chunk = Math.min(512, size - index * 512);
          await transport.send(makeHeader(cmd | 0x80, sub, total, index, chunk));
          packets.push(await transport.receive());
        }
        return packets;
      });
    },
    [requireTransport],
  );

  const probeWrite = useCallback(
    async (cmd: number, sub: number, data: Uint8Array) => {
      const transport = requireTransport();
      await transport.exclusive(async () => {
        await transport.writeBlock(cmd, sub, data);
        await sleep(100);
      });
      notify(`Wrote ${data.length} bytes with command 0x${cmd.toString(16)}`, 'success');
    },
    [notify, requireTransport],
  );

  const writeConfigBytes = useCallback(
    async (next: Uint8Array) => {
      const transport = requireTransport();
      try {
        await writeConfigOp(transport, next);
        setConfig(Uint8Array.from(next));
        setDeviceConfigVerified(true);
        notify('Config block written', 'success');
      } catch (caught) {
        notify(errorMessage(caught), 'error');
        pushLog({ dir: 'error', label: errorMessage(caught) });
        throw caught;
      }
    },
    [notify, pushLog, requireTransport],
  );

  useEffect(() => {
    if (!isWebHidSupported()) return;
    const onDisconnect = (event: Event) => {
      const device = (event as Event & { device?: HIDDevice }).device;
      if (!device) return;
      const transport = transportRef.current;
      if (transport instanceof HidTransport && transport.device === device) {
        transportRef.current = null;
        resetSessionState();
        setStatus('disconnected');
        notify('Keyboard disconnected', 'info');
      }
    };
    navigator.hid.addEventListener('disconnect', onDisconnect);
    return () => navigator.hid.removeEventListener('disconnect', onDisconnect);
  }, [notify, resetSessionState]);

  useEffect(() => {
    if (status !== 'connected' || !model?.supported || !deviceConfigVerified) return;
    const snapshot = {
      format: 'wk68-browser-cache',
      version: 1,
      savedAt: new Date().toISOString(),
      model: model.signature,
      config: config ? Array.from(config) : null,
      effectColors,
      perKey: perKey ? Array.from(perKey) : null,
      keymaps: {
        base: keymaps.base ? { ...keymaps.base, data: Array.from(keymaps.base.data) } : null,
        fn: keymaps.fn ? { ...keymaps.fn, data: Array.from(keymaps.fn.data) } : null,
      },
      keymapDirty,
      macros,
      macroBuffer: macroBuffer
        ? { ...macroBuffer, data: Array.from(macroBuffer.data) }
        : null,
      macrosDirty,
    };
    try {
      window.localStorage.setItem(DEVICE_CACHE_KEY, JSON.stringify(snapshot));
      cacheWriteErrorShown.current = false;
    } catch (caught) {
      if (!cacheWriteErrorShown.current) {
        const message = `Could not save the browser configuration cache: ${errorMessage(caught)}`;
        notify(message, 'error');
        pushLog({ dir: 'error', label: message });
        cacheWriteErrorShown.current = true;
      }
    }
  }, [
    config,
    deviceConfigVerified,
    effectColors,
    keymapDirty,
    keymaps,
    macroBuffer,
    macros,
    macrosDirty,
    model,
    notify,
    perKey,
    pushLog,
    status,
  ]);

  const configState = config ? parseConfig(config) : null;

  return {
    supported: isWebHidSupported(),
    status,
    model,
    deviceName,
    error,
    lightingWarning,
    log,
    toasts,
    clearLog,
    dismissToast,
    notify,
    connect,
    connectDemo,
    disconnect,
    config,
    configState,
    effectColors,
    refreshConfig,
    perKey,
    refreshPerKey,
    writePerKey,
    applyLighting,
    lightingSelfTest,
    keymaps,
    keymapDirty,
    readKeymapLayer,
    setKeymapEntry,
    setKeymapData,
    applyKeymap,
    writeKeymapData,
    macros,
    macroBuffer,
    macrosDirty,
    setMacros,
    removeMacro,
    refreshMacros,
    applyMacros,
    probeRead,
    probeWrite,
    writeConfigBytes,
  };
}
