import { useMemo, useState } from 'react';
import { Keyboard } from './Keyboard';
import { KeyPicker } from './KeyPicker';
import type { Session } from '../lib/useWk68';
import { layerKey } from '../lib/useWk68';
import {
  bindingLabel,
  decodeEntry,
  defaultMatrix,
  macroModeLabel,
  type Binding,
  type MacroMode,
  type MouseAction,
} from '../protocol/keymap';
import { KEYS, KEY_BY_MATRIX } from '../protocol/layout';
import { CONSUMER_KEYS, describeMods, hidKeyName } from '../protocol/keycodes';

interface KeymapProps {
  session: Session;
}

const MOUSE_ACTIONS: MouseAction[] = [
  'left',
  'right',
  'middle',
  'back',
  'forward',
  'double',
  'wheelUp',
  'wheelDown',
];

const MOUSE_LABELS: Record<MouseAction, string> = {
  left: 'Left click',
  right: 'Right click',
  middle: 'Middle click',
  back: 'Back button',
  forward: 'Forward button',
  double: 'Double click',
  wheelUp: 'Wheel up',
  wheelDown: 'Wheel down',
};

const MACRO_MODES: MacroMode[] = ['once', 'repeat', 'hold', 'untilAny'];

function shortLabel(binding: Binding): string {
  switch (binding.type) {
    case 'none':
      return '—';
    case 'disable':
      return 'OFF';
    case 'key': {
      const mods = describeMods(binding.mods);
      const name = hidKeyName(binding.code).replace(' Lock', '');
      return mods ? `${mods}+${name}` : name;
    }
    case 'media':
      return CONSUMER_KEYS.find((key) => key.code === binding.usage)?.name.replace('Browser ', '').replace('track', '') ?? 'Media';
    case 'mouse':
      return MOUSE_LABELS[binding.action].replace(' click', '').replace(' button', '');
    case 'macro':
      return `M${binding.index + 1}`;
    case 'special':
      return binding.bytes[0] === 0x0d ? 'Fn' : binding.bytes[0] === 0x07 ? 'Knob' : 'Special';
  }
}

export function Keymap({ session }: KeymapProps) {
  const [layer, setLayer] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const key = layerKey(layer);
  const km = session.keymaps[key];
  const dirty = session.keymapDirty[key];

  const bindings = useMemo(() => {
    if (!km) return [] as Binding[];
    return Array.from({ length: km.count }, (_, index) => decodeEntry(km.data, index * 4));
  }, [km]);

  const labels = useMemo(() => {
    const map = new Map<number, string>();
    if (!km) return map;
    for (const item of KEYS) {
      if (item.matrix < bindings.length) map.set(item.matrix, shortLabel(bindings[item.matrix]));
    }
    return map;
  }, [bindings, km]);

  const selectedKey = selected != null ? KEY_BY_MATRIX.get(selected) : undefined;
  const binding = selected != null ? bindings[selected] : undefined;

  const update = (next: Binding) => {
    if (selected == null) return;
    session.setKeymapEntry(layer, selected, next);
  };

  const chooseKey = (code: number, mods: number) => update({ type: 'key', mods, code });

  const switchType = (type: Binding['type']) => {
    if (type === binding?.type) return;
    switch (type) {
      case 'key':
        update({ type: 'key', mods: 0, code: selectedKey?.hid || 0x04 });
        break;
      case 'media':
        update({ type: 'media', usage: 0x00cd });
        break;
      case 'mouse':
        update({ type: 'mouse', action: 'left' });
        break;
      case 'macro':
        update({ type: 'macro', mode: 'once', count: 1, index: 0 });
        break;
      case 'disable':
        update({ type: 'disable' });
        break;
      case 'none':
        update({ type: 'none' });
        break;
      default:
        break;
    }
  };

  const loadDefaults = () => {
    if (!km) return;
    if (
      !window.confirm(
        'Replace this layer with generated per-key defaults? Entries for keys outside the 66-key map will be cleared. Read the layer again to discard.',
      )
    ) {
      return;
    }
    session.setKeymapData(layer, defaultMatrix(km.count));
  };

  const apply = async () => {
    setBusy(true);
    try {
      await session.applyKeymap(layer);
    } catch {
      /* surfaced by the session */
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Keymap</h1>
          <p className="muted">
            4 bytes per matrix slot · {km ? `${km.size} bytes / ${km.count} slots` : 'not read yet'}
            {dirty ? <span className="unsaved"> · unsaved changes</span> : null}
          </p>
        </div>
        <div className="head-actions">
          <button type="button" className="button ghost" onClick={() => void session.readKeymapLayer(layer)}>
            Read layer
          </button>
          <button type="button" className="button ghost" onClick={loadDefaults} disabled={!km}>
            Load defaults
          </button>
          <button type="button" className="button primary" onClick={() => void apply()} disabled={!km || !dirty || busy}>
            {busy ? <span className="spinner" /> : null}
            Apply layer
          </button>
        </div>
      </header>

      <div className="banner warn">
        <strong>Experimental until the probe confirms it.</strong> The matrix indices are currently assumed to
        equal LED indices. Reading is safe; writing uses the shared SinoWealth <code>0x03</code> block, and a
        full backup is available in Backup &amp; tools. Restore the vendor app if anything looks wrong.
      </div>

      <div className="keymap-layout">
        <section className="card keymap-board">
          <div className="layer-tabs">
            <button type="button" className={layer === 0 ? 'is-active' : ''} onClick={() => { setLayer(0); setSelected(null); }}>
              Base layer
            </button>
            <button type="button" className={layer === 1 ? 'is-active' : ''} onClick={() => { setLayer(1); setSelected(null); }}>
              Fn layer
            </button>
            <span className="spacer" />
            <span className={`badge ${dirty ? 'experimental' : 'confirmed'}`}>{dirty ? 'Unsaved' : 'In sync'}</span>
          </div>

          {km ? (
            <div className="keyboard-wrap">
              <Keyboard
                bindingLabels={labels}
                selected={selected}
                onKeyClick={(item) => {
                  if (item.matrix >= bindings.length) {
                    session.notify(`Matrix index ${item.matrix} is outside the ${bindings.length}-slot block`, 'error');
                    return;
                  }
                  setSelected(item.matrix);
                }}
              />
            </div>
          ) : (
            <div className="empty-state">
              <p>The keymap has not been read yet.</p>
              <button type="button" className="button primary" onClick={() => void session.readKeymapLayer(layer)}>
                Read {layer === 0 ? 'base' : 'Fn'} layer
              </button>
            </div>
          )}
        </section>

        <aside className="card keymap-editor">
          <div className="card-head">
            <h2>{selectedKey ? selectedKey.label : selected != null ? `Slot ${selected}` : 'Binding'}</h2>
            {selected != null ? <span className="muted small">matrix {selected}</span> : null}
          </div>

          {binding ? (
            <>
              <div className="current-binding">
                <span className="muted small">Current</span>
                <strong>{bindingLabel(binding)}</strong>
              </div>
              <div className="type-grid">
                {(['key', 'media', 'mouse', 'macro', 'disable', 'none'] as const).map((type) => (
                  <button
                    key={type}
                    type="button"
                    className={`type-tile ${binding.type === type ? 'is-active' : ''}`}
                    onClick={() => switchType(type)}
                    disabled={type === 'macro' && session.macros.length === 0}
                  >
                    {type === 'none' ? 'None' : type === 'disable' ? 'Disabled' : type[0].toUpperCase() + type.slice(1)}
                  </button>
                ))}
              </div>

              {binding.type === 'key' ? (
                <div className="binding-editor">
                  <p className="hint">Modifiers are stored as a HID bitmask in byte 1.</p>
                  <button type="button" className="button primary" onClick={() => setPickerOpen(true)}>
                    Choose key…
                  </button>
                </div>
              ) : null}

              {binding.type === 'media' ? (
                <label className="field">
                  <span>Media / system key</span>
                  <select
                    value={binding.usage}
                    onChange={(event) => update({ type: 'media', usage: Number(event.target.value) })}
                  >
                    {CONSUMER_KEYS.map((item) => (
                      <option key={item.code} value={item.code}>
                        {item.name}
                      </option>
                    ))}
                    {CONSUMER_KEYS.every((item) => item.code !== binding.usage) ? (
                      <option value={binding.usage}>Custom 0x{binding.usage.toString(16)}</option>
                    ) : null}
                  </select>
                </label>
              ) : null}

              {binding.type === 'mouse' ? (
                <label className="field">
                  <span>Mouse action</span>
                  <select
                    value={binding.action}
                    onChange={(event) => update({ type: 'mouse', action: event.target.value as MouseAction })}
                  >
                    {MOUSE_ACTIONS.map((action) => (
                      <option key={action} value={action}>
                        {MOUSE_LABELS[action]}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              {binding.type === 'macro' ? (
                <div className="form-grid">
                  <label className="field">
                    <span>Macro</span>
                    <select
                      value={binding.index}
                      onChange={(event) => update({ ...binding, index: Number(event.target.value) })}
                    >
                      {session.macros.map((macro, index) => (
                        <option key={index} value={index}>
                          #{index + 1} {macro.name || '(unnamed)'}
                        </option>
                      ))}
                      {binding.index >= session.macros.length ? (
                        <option value={binding.index}>Missing macro #{binding.index + 1}</option>
                      ) : null}
                    </select>
                  </label>
                  <label className="field">
                    <span>Playback</span>
                    <select
                      value={binding.mode}
                      onChange={(event) => update({ ...binding, mode: event.target.value as MacroMode })}
                    >
                      {MACRO_MODES.map((mode) => (
                        <option key={mode} value={mode}>
                          {macroModeLabel(mode)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {binding.mode === 'repeat' ? (
                    <label className="field">
                      <span>Repeat count</span>
                      <input
                        type="number"
                        min={1}
                        max={255}
                        value={binding.count}
                        onChange={(event) => update({ ...binding, count: Number(event.target.value) })}
                      />
                    </label>
                  ) : null}
                </div>
              ) : null}

              {binding.type === 'special' ? (
                <p className="hint">
                  Unknown or firmware-specific entry, preserved byte-for-byte:{' '}
                  <code>{binding.bytes.map((value) => value.toString(16).padStart(2, '0')).join(' ')}</code>
                </p>
              ) : null}

              {binding.type === 'disable' ? (
                <p className="hint">The firmware ignores this key. Stored as <code>05 03 00 00</code>.</p>
              ) : null}

              {binding.type === 'none' ? (
                <p className="hint">An all-zero entry means “no function” on this keyboard.</p>
              ) : null}
            </>
          ) : (
            <p className="muted">Select a key on the board to edit its binding.</p>
          )}
        </aside>
      </div>

      {km ? (
        <details className="card raw-table">
          <summary>All {km.count} matrix entries</summary>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Bytes</th>
                  <th>Decoded</th>
                  <th>Key</th>
                </tr>
              </thead>
              <tbody>
                {bindings.map((item, index) => (
                  <tr key={index} className={selected === index ? 'is-selected' : ''} onClick={() => setSelected(index)}>
                    <td className="mono">{index}</td>
                    <td className="mono">
                      {Array.from(km.data.slice(index * 4, index * 4 + 4), (value) =>
                        value.toString(16).padStart(2, '0'),
                      ).join(' ')}
                    </td>
                    <td>{bindingLabel(item)}</td>
                    <td>{KEY_BY_MATRIX.get(index)?.label ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}

      <KeyPicker open={pickerOpen} title="Bind key" onClose={() => setPickerOpen(false)} onPick={chooseKey} />
    </div>
  );
}
