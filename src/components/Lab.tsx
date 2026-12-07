import { useMemo, useRef, useState } from 'react';
import type { LightingTestResult, Session } from '../lib/useWk68';
import { hexCompact, parseHex } from '../protocol/hid';
import { EFFECTS } from '../protocol/wk68';

interface LabProps {
  session: Session;
}

interface BackupBlock {
  id: string;
  label: string;
  cmd: number;
  sub: number;
  size: number;
  hex: string;
}

interface Backup {
  format: 'wk68-web-backup';
  version: 1;
  created: string;
  model: string;
  device: string;
  blocks: BackupBlock[];
}

type Pending =
  | { kind: 'block'; block: BackupBlock }
  | { kind: 'config'; hex: string }
  | { kind: 'raw'; cmd: number; sub: number; hex: string };

const STORAGE_KEY = 'wk68-web:last-backup';

function formatHexDump(bytes: Uint8Array): string {
  const lines: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 16) {
    const slice = Array.from(bytes.subarray(offset, offset + 16));
    const hex = slice.map((value) => value.toString(16).padStart(2, '0')).join(' ').padEnd(47, ' ');
    const ascii = slice.map((value) => (value >= 32 && value < 127 ? String.fromCharCode(value) : '.')).join('');
    lines.push(`${offset.toString(16).padStart(4, '0')}  ${hex}  ${ascii}`);
  }
  return lines.join('\n');
}

function flattenPackets(packets: Uint8Array[], size: number): Uint8Array {
  const out = new Uint8Array(size);
  let offset = 0;
  for (const packet of packets) {
    const chunk = Math.min(512, size - offset);
    if (chunk <= 0) break;
    out.set(packet.subarray(8, 8 + chunk), offset);
    offset += chunk;
  }
  return out;
}

function downloadJson(name: string, value: unknown) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

function parseBackup(text: string): Backup {
  const value = JSON.parse(text) as Backup;
  if (value.format !== 'wk68-web-backup' || !Array.isArray(value.blocks)) {
    throw new Error('Not a WK68 web backup file');
  }
  return value;
}

export function Lab({ session }: LabProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [probeCmd, setProbeCmd] = useState('03');
  const [probeSub, setProbeSub] = useState('0');
  const [probeSize, setProbeSize] = useState('512');
  const [packets, setPackets] = useState<Uint8Array[] | null>(null);
  const [packetSize, setPacketSize] = useState(0);
  const [backup, setBackup] = useState<Backup | null>(() => {
    // Restore the last backup immediately so the card never flashes empty.
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      return stored ? parseBackup(stored) : null;
    } catch {
      return null;
    }
  });
  const [pending, setPending] = useState<Pending | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [rawCmd, setRawCmd] = useState('03');
  const [rawSub, setRawSub] = useState('0');
  const [rawHex, setRawHex] = useState('');
  const [configEdit, setConfigEdit] = useState('');
  const [seenConfig, setSeenConfig] = useState<Uint8Array | null>(null);
  const [testEffect, setTestEffect] = useState(() =>
    String(session.configState?.effectId === 3 ? 4 : 3),
  );
  const [testResult, setTestResult] = useState<LightingTestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  // Mirror a newly read/written config into the editable hex box during render
  // so the box is correct on the first paint after a read.
  if (session.config && session.config !== seenConfig) {
    setSeenConfig(session.config);
    setConfigEdit(hexCompact(session.config, session.config.length));
  }

  const config = session.config;
  const configState = session.configState;
  const packetsData = useMemo(() => (packets ? flattenPackets(packets, packetSize) : null), [packets, packetSize]);

  const runProbe = async () => {
    const cmd = Number.parseInt(probeCmd.replace(/0x/i, ''), 16);
    const sub = Number.parseInt(probeSub.replace(/0x/i, ''), 16);
    const size = Number.parseInt(probeSize, 10);
    if (Number.isNaN(cmd) || Number.isNaN(sub) || !Number.isFinite(size) || size < 1 || size > 8192) {
      session.notify('Enter a command, sub-index and size between 1 and 8192', 'error');
      return;
    }
    setBusy('Reading raw block…');
    try {
      const result = await session.probeRead(cmd, sub, size);
      setPackets(result);
      setPacketSize(size);
    } catch (caught) {
      session.notify(caught instanceof Error ? caught.message : String(caught), 'error');
    } finally {
      setBusy(null);
    }
  };

  const runLightingTest = async () => {
    setTesting(true);
    try {
      const result = await session.lightingSelfTest(Number.parseInt(testEffect, 10));
      setTestResult(result);
    } catch (caught) {
      session.notify(caught instanceof Error ? caught.message : String(caught), 'error');
    } finally {
      setTesting(false);
    }
  };

  const testReport = testResult
    ? [
        `WK68 lighting self-test · ${testResult.applied ? 'write accepted' : 'write not reflected'}`,
        `model: ${session.model?.signature ?? 'unknown'} · device: ${session.deviceName}`,
        `test effect: ${testResult.testEffectId}`,
        `effect byte before: ${testResult.before[18]} · after: ${testResult.after?.[18] ?? 'n/a'}`,
        ...testResult.steps.map((step) => `[${step.status}] ${step.label}: ${step.detail}`),
        `before: ${hexCompact(testResult.before)}`,
        `after: ${testResult.after ? hexCompact(testResult.after) : 'n/a'}`,
        'log:',
        ...session.log.map((entry) => `${entry.dir}\t${entry.label}\t${entry.hex ?? ''}`),
      ].join('\n')
    : '';

  const createBackup = async () => {
    setBusy('Reading every block for the backup…');
    setBackupError(null);
    try {
      const blocks: BackupBlock[] = [];
      const configBytes = await session.refreshConfig();
      if (configBytes) {
        blocks.push({
          id: 'config',
          label: 'Config (0x04/0x84)',
          cmd: 0x04,
          sub: 0,
          size: configBytes.length,
          hex: hexCompact(configBytes, configBytes.length),
        });
      }
      for (const layer of [0, 1]) {
        const keymap = await session.readKeymapLayer(layer);
        if (keymap) {
          blocks.push({
            id: layer === 0 ? 'keymapBase' : 'keymapFn',
            label: `${layer === 0 ? 'Base' : 'Fn'} keymap (0x03/0x83)`,
            cmd: 0x03,
            sub: layer,
            size: keymap.data.length,
            hex: hexCompact(keymap.data, keymap.data.length),
          });
        }
      }
      const colors = await session.refreshPerKey();
      if (colors) {
        blocks.push({
          id: 'perKey',
          label: 'Per-key colours (0x06/0x86, 96 × RGB)',
          cmd: 0x06,
          sub: 0,
          size: colors.length,
          hex: hexCompact(colors, colors.length),
        });
      }
      const macro = await session.refreshMacros();
      if (macro) {
        blocks.push({
          id: 'macros',
          label: 'Macro buffer (0x05/0x85)',
          cmd: 0x05,
          sub: 0,
          size: macro.data.length,
          hex: hexCompact(macro.data, macro.data.length),
        });
      }
      try {
        const tablePackets = await session.probeRead(0x0a, 0, 512);
        const table = flattenPackets(tablePackets, 512);
        blocks.push({
          id: 'colorTable',
          label: 'Effect colour table (0x0A/0x8A)',
          cmd: 0x0a,
          sub: 0,
          size: table.length,
          hex: hexCompact(table, table.length),
        });
      } catch {
        /* colour table is optional */
      }
      const requiredBlocks = ['config', 'keymapBase', 'keymapFn', 'perKey', 'macros'];
      const missingBlocks = requiredBlocks.filter((id) => !blocks.some((block) => block.id === id));
      if (missingBlocks.length) {
        throw new Error(
          `Backup incomplete: could not read ${missingBlocks.join(', ')}. Reconnect or retry to create a full backup.`,
        );
      }
      const value: Backup = {
        format: 'wk68-web-backup',
        version: 1,
        created: new Date().toISOString(),
        model: session.model?.signature ?? 'unknown',
        device: session.deviceName,
        blocks,
      };
      setBackup(value);
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
      downloadJson(`wk68-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, value);
      session.notify(`Backup created with ${blocks.length} blocks`, 'success');
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught);
      setBackupError(message);
      session.notify(message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const loadBackupFile = async (file: File) => {
    try {
      const value = parseBackup(await file.text());
      setBackup(value);
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
      session.notify(`Loaded backup from ${new Date(value.created).toLocaleString()}`, 'success');
    } catch (caught) {
      session.notify(caught instanceof Error ? caught.message : 'Could not read backup', 'error');
    }
  };

  const executePending = async () => {
    if (!pending) return;
    setBusy('Writing to the keyboard…');
    try {
      if (pending.kind === 'config') {
        await session.writeConfigBytes(parseHex(pending.hex));
      } else if (pending.kind === 'raw') {
        await session.probeWrite(pending.cmd, pending.sub, parseHex(pending.hex));
      } else {
        const block = pending.block;
        const bytes = parseHex(block.hex);
        if (block.id === 'config') await session.writeConfigBytes(bytes);
        else if (block.id === 'perKey') await session.writePerKey(bytes);
        else if (block.id === 'keymapBase') await session.writeKeymapData(0, bytes);
        else if (block.id === 'keymapFn') await session.writeKeymapData(1, bytes);
        else await session.probeWrite(block.cmd, block.sub, bytes);
      }
      setPending(null);
      setConfirmText('');
    } catch {
      /* the session already surfaced the error */
    } finally {
      setBusy(null);
    }
  };

  const pendingLabel =
    pending?.kind === 'block'
      ? pending.block.label
      : pending?.kind === 'config'
        ? 'Config block from editor'
        : pending?.kind === 'raw'
          ? `Raw write cmd 0x${pending.cmd.toString(16)} sub ${pending.sub}`
          : '';

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Backup &amp; tools</h1>
          <p className="muted">
            Probe the firmware, inspect raw blocks and keep a restorable backup. Everything here is
            read-first; writes require typed confirmation.
          </p>
        </div>
        <div className="head-actions">
          <button type="button" className="button primary" onClick={() => void createBackup()} disabled={busy !== null}>
            {busy ? <span className="spinner" /> : null}
            Create full backup
          </button>
        </div>
      </header>

      <div className="banner info">
        <strong>Recommended.</strong> Create a full backup before writing keymaps or macros.
        The JSON is downloaded and also kept in this browser. If a write ever goes wrong, restore the
        relevant block here or use the vendor software.
      </div>

      <div className="lab-grid">
        <section className="card">
          <div className="card-head">
            <h2>Lighting write self-test</h2>
            <span className={`badge ${testResult ? (testResult.applied ? 'confirmed' : 'danger') : 'experimental'}`}>
              {testResult ? (testResult.applied ? 'Write accepted' : 'No change') : 'Diagnostic'}
            </span>
          </div>
          <p className="hint">
            Writes one known effect, reads the config back, then restores the effect you had. Use this
            when clicking an effect in Lighting seems to do nothing — it separates a failed USB write
            from firmware that ignores the write.
          </p>
          <div className="test-form">
            <label className="field">
              <span>Test effect</span>
              <select value={testEffect} onChange={(event) => setTestEffect(event.target.value)}>
                {EFFECTS.map((effect) => (
                  <option key={effect.id} value={effect.id}>
                    {effect.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="button primary"
              onClick={() => void runLightingTest()}
              disabled={testing || busy !== null}
            >
              {testing ? <span className="spinner" /> : null}
              {testing ? 'Testing…' : 'Run write test'}
            </button>
          </div>

          {testResult ? (
            <div className="test-result">
              <ul className="test-steps">
                {testResult.steps.map((step) => (
                  <li key={step.label} className={`test-step is-${step.status}`}>
                    <span className="test-mark">{step.status === 'ok' ? '✓' : step.status === 'warn' ? '!' : '✕'}</span>
                    <div>
                      <strong>{step.label}</strong>
                      <span>{step.detail}</span>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="test-actions">
                <span className="mono small">
                  byte 18: {testResult.before[18]} → {testResult.after?.[18] ?? 'n/a'} (expected{' '}
                  {testResult.testEffectId})
                </span>
                <button
                  type="button"
                  className="button ghost small"
                  onClick={() => void navigator.clipboard.writeText(testReport)}
                >
                  Copy report
                </button>
              </div>
            </div>
          ) : null}

          <p className="hint">
            If the write is accepted but the key LEDs stay dark, lighting may be switched off on the
            keyboard itself: press <kbd>Fn</kbd>+<kbd>Backspace</kbd> to toggle it, or{' '}
            <kbd>Fn</kbd>+<kbd>↑</kbd> to raise brightness.
          </p>
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Raw block explorer</h2>
            <span className="badge experimental">Read-only</span>
          </div>
          <div className="probe-form">
            <label className="field">
              <span>Command</span>
              <input className="text-input mono" value={probeCmd} onChange={(event) => setProbeCmd(event.target.value)} />
            </label>
            <label className="field">
              <span>Sub</span>
              <input className="text-input mono" value={probeSub} onChange={(event) => setProbeSub(event.target.value)} />
            </label>
            <label className="field">
              <span>Size (bytes)</span>
              <input className="text-input mono" value={probeSize} onChange={(event) => setProbeSize(event.target.value)} />
            </label>
            <button type="button" className="button" onClick={() => void runProbe()} disabled={busy !== null}>
              Read
            </button>
          </div>
          <div className="quick-reads">
            {[
              ['Config', '84', '0', '136'],
              ['Base keymap', '03', '0', '512'],
              ['Fn keymap', '03', '1', '512'],
              ['Macros', '05', '0', '1024'],
              ['Per-key', '06', '0', '378'],
              ['Colour table', '0a', '0', '512'],
            ].map(([label, cmd, sub, size]) => (
              <button
                key={label}
                type="button"
                className="chip"
                onClick={() => {
                  setProbeCmd(cmd);
                  setProbeSub(sub);
                  setProbeSize(size);
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {packets && packetsData ? (
            <div className="probe-output">
              <div className="probe-meta">
                <span className="mono">
                  {packets.length} packet{packets.length === 1 ? '' : 's'} · {packetSize} bytes
                </span>
                <span className="spacer" />
                <button type="button" className="button ghost small" onClick={() => downloadJson('wk68-raw-block.json', { cmd: probeCmd, sub: probeSub, size: packetSize, packets: packets.map((packet) => hexCompact(packet, packet.length)) })}>
                  Save JSON
                </button>
                <button type="button" className="button ghost small" onClick={() => void navigator.clipboard.writeText(formatHexDump(packetsData))}>
                  Copy dump
                </button>
              </div>
              <pre className="hexdump">{formatHexDump(packetsData)}</pre>
              <details>
                <summary>First full packet (header + 512 bytes)</summary>
                <pre className="hexdump">{formatHexDump(packets[0])}</pre>
              </details>
            </div>
          ) : null}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Backup &amp; restore</h2>
            {backup ? <span className="muted small">{new Date(backup.created).toLocaleString()}</span> : null}
          </div>
          {backupError ? <div className="banner error" role="alert">{backupError}</div> : null}
          <div className="backup-actions">
            <button type="button" className="button ghost" onClick={() => fileInput.current?.click()}>
              Load backup file…
            </button>
            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void loadBackupFile(file);
                event.target.value = '';
              }}
            />
            {backup ? (
              <button type="button" className="button ghost" onClick={() => downloadJson('wk68-backup.json', backup)}>
                Download current
              </button>
            ) : null}
          </div>
          {backup ? (
            <ul className="block-list">
              {backup.blocks.map((block) => (
                <li key={block.id}>
                  <div>
                    <strong>{block.label}</strong>
                    <span className="muted small">
                      {block.size} B · cmd 0x{block.cmd.toString(16)} sub {block.sub}
                    </span>
                  </div>
                  <button type="button" className="button small" onClick={() => setPending({ kind: 'block', block })}>
                    Restore
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No backup in this browser yet. Creating one before making changes is recommended.</p>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Config inspector</h2>
            <button type="button" className="button ghost small" onClick={() => void session.refreshConfig()}>
              Reload
            </button>
          </div>
          {configState ? (
            <div className="config-facts">
              <div>
                <span>Effect</span>
                <strong>{EFFECTS.find((effect) => effect.id === configState.effectId)?.name ?? configState.effectId}</strong>
              </div>
              <div>
                <span>Brightness</span>
                <strong>{configState.brightness}/4</strong>
              </div>
              <div>
                <span>Speed</span>
                <strong>{configState.speed}/4</strong>
              </div>
              <div>
                <span>Custom per-key</span>
                <strong>{configState.customPerKey ? 'Yes' : 'No'}</strong>
              </div>
              <div>
                <span>Bottom</span>
                <strong>
                  mode {configState.bottom.mode} · colour {configState.bottom.color} · {configState.bottom.brightness}/4
                </strong>
              </div>
            </div>
          ) : null}
          {config ? <pre className="hexdump small">{formatHexDump(config)}</pre> : <p className="muted">Config not read.</p>}
          <div className="config-editor">
            <textarea
              className="text-input mono"
              rows={4}
              value={configEdit}
              onChange={(event) => setConfigEdit(event.target.value)}
              spellCheck={false}
            />
            <button
              type="button"
              className="button danger small"
              onClick={() => setPending({ kind: 'config', hex: configEdit })}
              disabled={configEdit.replace(/[^0-9a-f]/gi, '').length !== 272}
            >
              Write config block
            </button>
          </div>
          <p className="hint">
            The config is 136 bytes; bytes 134–135 must stay <code>5A A5</code>. Use this to test candidate
            offsets for sleep or debounce after diffing vendor-app writes.
          </p>
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Advanced raw write</h2>
            <span className="badge danger">Careful</span>
          </div>
          <p className="hint">
            Writes the block at packet offset 8 exactly as entered. The block signature is your
            responsibility. Useful for restoring a captured block or testing a probe.
          </p>
          <div className="probe-form">
            <label className="field">
              <span>Command</span>
              <input className="text-input mono" value={rawCmd} onChange={(event) => setRawCmd(event.target.value)} />
            </label>
            <label className="field">
              <span>Sub</span>
              <input className="text-input mono" value={rawSub} onChange={(event) => setRawSub(event.target.value)} />
            </label>
          </div>
          <textarea
            className="text-input mono"
            rows={6}
            placeholder="5a a5 … (hex)"
            value={rawHex}
            onChange={(event) => setRawHex(event.target.value)}
            spellCheck={false}
          />
          <button
            type="button"
            className="button danger"
            onClick={() => {
              const cmd = Number.parseInt(rawCmd.replace(/0x/i, ''), 16);
              const sub = Number.parseInt(rawSub.replace(/0x/i, ''), 16);
              if (Number.isNaN(cmd) || Number.isNaN(sub) || !rawHex.trim()) {
                session.notify('Enter a command, sub-index and hex payload', 'error');
                return;
              }
              setPending({ kind: 'raw', cmd, sub, hex: rawHex });
            }}
          >
            Write block
          </button>
        </section>
      </div>

      <section className="card log-card">
        <div className="card-head">
          <h2>HID log</h2>
          <div className="head-actions">
            <button
              type="button"
              className="button ghost small"
              onClick={() => void navigator.clipboard.writeText(session.log.map((entry) => `${entry.dir}\t${entry.label}\t${entry.hex ?? ''}`).join('\n'))}
            >
              Copy
            </button>
            <button type="button" className="button ghost small" onClick={session.clearLog}>
              Clear
            </button>
          </div>
        </div>
        <div className="log-list">
          {session.log.length === 0 ? <p className="muted">No traffic yet.</p> : null}
          {session.log.map((entry) => (
            <div key={entry.id} className={`log-row log-${entry.dir}`}>
              <span className="log-time">{new Date(entry.time).toLocaleTimeString()}</span>
              <span className="log-dir">{entry.dir}</span>
              <span className="log-label">{entry.label}</span>
              {entry.hex ? <code className="log-hex">{entry.hex}</code> : null}
            </div>
          ))}
        </div>
      </section>

      {pending ? (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setPending(null)}>
          <div className="modal confirm-modal" role="dialog" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <h2>Confirm write</h2>
              <button type="button" className="icon-button" onClick={() => setPending(null)} aria-label="Close">
                ✕
              </button>
            </div>
            <p>
              You are about to write <strong>{pendingLabel}</strong> to the keyboard. This changes device
              state. A backup is recommended so you can restore the current settings if needed.
            </p>
            <label className="field">
              <span>Type WRITE to continue</span>
              <input
                className="text-input"
                autoFocus
                value={confirmText}
                onChange={(event) => setConfirmText(event.target.value)}
                placeholder="WRITE"
              />
            </label>
            <div className="modal-actions">
              <button type="button" className="button ghost" onClick={() => setPending(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="button danger"
                disabled={confirmText.trim().toUpperCase() !== 'WRITE' || busy !== null}
                onClick={() => void executePending()}
              >
                {busy ? <span className="spinner" /> : null}
                Write to keyboard
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
