import { useEffect, useRef, useState } from 'react';
import { HID_KEY_GROUPS, MODIFIERS } from '../protocol/keycodes';

interface KeyPickerProps {
  open: boolean;
  title?: string;
  onClose: () => void;
  onPick: (code: number, mods: number) => void;
}

export function KeyPicker({ open, title = 'Pick a key', onClose, onPick }: KeyPickerProps) {
  const [search, setSearch] = useState('');
  const [mods, setMods] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  const inputRef = useRef<HTMLInputElement>(null);

  // Reset the query and modifiers each time the dialog is opened. Adjusting
  // state during render is React's recommended alternative to an effect here;
  // it avoids a flash of the previous search before the focus effect runs.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setSearch('');
      setMods(0);
    }
  }

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 40);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const query = search.trim().toLowerCase();
  const groups = HID_KEY_GROUPS.map((group) => ({
    name: group.name,
    keys: group.keys.filter((key) => !query || key.name.toLowerCase().includes(query)),
  })).filter((group) => group.keys.length > 0);

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <div className="modal" role="dialog" aria-label={title} onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <input
          ref={inputRef}
          className="text-input"
          placeholder="Search keys…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <div className="mod-row">
          <span className="muted">Modifiers</span>
          {MODIFIERS.map((modifier) => (
            <label key={modifier.bit} className={`chip ${mods & modifier.bit ? 'is-on' : ''}`}>
              <input
                type="checkbox"
                checked={(mods & modifier.bit) !== 0}
                onChange={() =>
                  setMods((previous) => (previous & modifier.bit ? previous & ~modifier.bit : previous | modifier.bit))
                }
              />
              {modifier.name}
            </label>
          ))}
        </div>
        <div className="picker-scroll">
          {groups.length === 0 ? <p className="muted">No matching keys.</p> : null}
          {groups.map((group) => (
            <section key={group.name} className="picker-group">
              <h3>{group.name}</h3>
              <div className="picker-grid">
                {group.keys.map((key) => (
                  <button
                    key={`${group.name}-${key.code}`}
                    type="button"
                    className="picker-key"
                    onClick={() => {
                      onPick(key.code, mods);
                      onClose();
                    }}
                  >
                    {key.name}
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
