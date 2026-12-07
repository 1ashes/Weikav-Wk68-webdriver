import { useEffect, useState } from 'react';
import { KeyPicker } from './KeyPicker';
import type { Session } from '../lib/useWk68';
import { macroSummary, type Macro, type MacroEvent } from '../protocol/macros';
import { hidFromEventCode, hidKeyName } from '../protocol/keycodes';

interface MacrosProps {
  session: Session;
}

export function Macros({ session }: MacrosProps) {
  const [selected, setSelected] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [busy, setBusy] = useState(false);

  const macros = session.macros;
  const macro = macros[selected] as Macro | undefined;

  const updateMacro = (patch: Partial<Macro>) => {
    if (!macro) return;
    session.setMacros(macros.map((item, index) => (index === selected ? { ...item, ...patch } : item)));
  };

  const setEvents = (events: MacroEvent[]) => updateMacro({ events });

  const addKey = (code: number) => {
    if (!macro) return;
    setEvents([
      ...macro.events,
      { type: 'key', down: true, code, delay: 30 },
      { type: 'key', down: false, code, delay: 60 },
    ]);
  };

  const addMouse = (code: number) => {
    if (!macro) return;
    setEvents([
      ...macro.events,
      { type: 'mouse', down: true, code, delay: 40 },
      { type: 'mouse', down: false, code, delay: 80 },
    ]);
  };

  const addDelay = () => {
    if (!macro || macro.events.length === 0) return;
    const events = macro.events.map((event, index) =>
      index === macro.events.length - 1 ? { ...event, delay: Math.min(0xfffff, event.delay + 100) } : event,
    );
    setEvents(events);
  };

  const removeEvent = (index: number) => {
    if (!macro) return;
    setEvents(macro.events.filter((_, itemIndex) => itemIndex !== index));
  };

  const updateDelay = (index: number, delay: number) => {
    if (!macro) return;
    setEvents(
      macro.events.map((event, itemIndex) =>
        itemIndex === index ? { ...event, delay: Math.max(0, Math.min(0xfffff, delay)) } : event,
      ),
    );
  };

  useEffect(() => {
    if (!capturing) return;
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') {
        setCapturing(false);
        return;
      }
      if (event.repeat) return;
      const code = hidFromEventCode(event.code);
      if (code != null) {
        addKey(code);
        setCapturing(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  });

  const addMacro = () => {
    const next = [...macros, { name: `Macro ${macros.length + 1}`, events: [] }];
    session.setMacros(next);
    setSelected(next.length - 1);
  };

  const deleteMacro = () => {
    if (!macro) return;
    if (!window.confirm(`Delete “${macro.name || 'unnamed'}”? Referencing base/Fn bindings will be cleared or shifted.`)) {
      return;
    }
    session.removeMacro(selected);
    setSelected(Math.max(0, Math.min(selected, macros.length - 2)));
  };

  const apply = async () => {
    setBusy(true);
    try {
      await session.applyMacros();
    } catch {
      /* surfaced by the session */
    } finally {
      setBusy(false);
    }
  };

  const eventLabel = (event: MacroEvent) =>
    event.type === 'key'
      ? `${event.down ? 'Press' : 'Release'} ${hidKeyName(event.code)}`
      : event.type === 'mouse'
        ? `${event.down ? 'Press' : 'Release'} mouse ${event.code}`
        : `Wheel ${event.code}`;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Macros</h1>
          <p className="muted">
            {macros.length} macro{macros.length === 1 ? '' : 's'} · indices are referenced by key bindings
            {session.macrosDirty ? <span className="unsaved"> · unsaved changes</span> : null}
          </p>
        </div>
        <div className="head-actions">
          <button type="button" className="button ghost" onClick={() => void session.refreshMacros()}>
            Read macros
          </button>
          <button type="button" className="button primary" onClick={() => void apply()} disabled={busy || !session.macrosDirty}>
            {busy ? <span className="spinner" /> : null}
            Write macro buffer
          </button>
        </div>
      </header>

      <div className="banner info">
        <strong>Macro protocol.</strong> The WK68 uses the shared SinoWealth macro buffer: a table of{' '}
        <code>u16 address, u16 size</code> entries, a UTF-16 name and 4-byte events. Delete operations
        also update macro bindings in both keymap layers.
      </div>

      <div className="macro-layout">
        <aside className="card macro-list">
          <div className="card-head">
            <h2>Macro list</h2>
            <button type="button" className="button ghost small" onClick={addMacro}>
              + Add
            </button>
          </div>
          <div className="macro-items">
            {macros.length === 0 ? <p className="muted">No macros yet.</p> : null}
            {macros.map((item, index) => (
              <button
                key={index}
                type="button"
                className={`macro-item ${index === selected ? 'is-active' : ''}`}
                onClick={() => setSelected(index)}
              >
                <span className="macro-index">#{index + 1}</span>
                <span className="macro-name">{item.name || '(unnamed)'}</span>
                <span className="macro-summary">{macroSummary(item)}</span>
              </button>
            ))}
          </div>
        </aside>

        <section className="card macro-editor">
          {macro ? (
            <>
              <div className="card-head">
                <h2>Edit macro #{selected + 1}</h2>
                <button type="button" className="button danger small" onClick={deleteMacro}>
                  Delete
                </button>
              </div>
              <label className="field">
                <span>Name</span>
                <input
                  className="text-input"
                  maxLength={60}
                  value={macro.name}
                  onChange={(event) => updateMacro({ name: event.target.value })}
                />
              </label>

              <div className="macro-actions">
                <button type="button" className="button" onClick={() => setPickerOpen(true)}>
                  Add key…
                </button>
                <button
                  type="button"
                  className={`button ${capturing ? 'primary' : ''}`}
                  onClick={() => setCapturing((value) => !value)}
                >
                  {capturing ? 'Press a key… (Esc to cancel)' : 'Capture key'}
                </button>
                <button type="button" className="button" onClick={() => addMouse(1)}>
                  + Left click
                </button>
                <button type="button" className="button" onClick={() => addMouse(2)}>
                  + Right click
                </button>
                <button type="button" className="button" onClick={() => addMouse(4)}>
                  + Middle click
                </button>
                <button type="button" className="button ghost" onClick={addDelay} disabled={macro.events.length === 0}>
                  + 100 ms
                </button>
                <button
                  type="button"
                  className="button ghost"
                  onClick={() => setEvents([])}
                  disabled={macro.events.length === 0}
                >
                  Clear
                </button>
              </div>

              {macro.events.length === 0 ? (
                <div className="empty-state">
                  <p>No events. Add a key, a mouse click, or capture a key press.</p>
                </div>
              ) : (
                <ol className="event-list">
                  {macro.events.map((event, index) => (
                    <li key={index} className={`event-row event-${event.type}`}>
                      <span className="event-index">{index + 1}</span>
                      <span className="event-label">{eventLabel(event)}</span>
                      <label className="event-delay">
                        <span>delay</span>
                        <input
                          type="number"
                          min={0}
                          max={1048575}
                          step={10}
                          value={event.delay}
                          onChange={(input) => updateDelay(index, Number(input.target.value))}
                        />
                        <span>ms</span>
                      </label>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label="Remove event"
                        onClick={() => removeEvent(index)}
                      >
                        ✕
                      </button>
                    </li>
                  ))}
                </ol>
              )}

              <p className="hint">
                The delay is stored on the event itself (the F75-family format has no standalone delay
                records). “+100 ms” extends the last event.
              </p>
            </>
          ) : (
            <div className="empty-state">
              <p>Add a macro to get started.</p>
              <button type="button" className="button primary" onClick={addMacro}>
                + New macro
              </button>
            </div>
          )}
        </section>
      </div>

      <KeyPicker
        open={pickerOpen}
        title="Add key to macro"
        onClose={() => setPickerOpen(false)}
        onPick={(code) => addKey(code)}
      />
    </div>
  );
}
