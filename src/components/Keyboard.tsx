import { KEYS, KEYBOARD_HEIGHT, KEYBOARD_WIDTH, type KeyDef } from '../protocol/layout';

const UNIT = 34;
const ROW_HEIGHT = 41;
const GAP = 5;

export type ColorMap = Record<number, string> | Map<number, string>;

interface KeyboardProps {
  colors?: ColorMap;
  bindingLabels?: Map<number, string>;
  onKeyClick?: (key: KeyDef) => void;
  selected?: number | null;
  readOnly?: boolean;
  className?: string;
}

function lookup(map: ColorMap | undefined, key: number): string | undefined {
  if (!map) return undefined;
  return map instanceof Map ? map.get(key) : map[key];
}

export function Keyboard({
  colors,
  bindingLabels,
  onKeyClick,
  selected,
  readOnly = false,
  className = '',
}: KeyboardProps) {
  return (
    <div
      className={`keyboard ${className}`}
      style={{
        width: KEYBOARD_WIDTH * UNIT,
        height: KEYBOARD_HEIGHT * ROW_HEIGHT,
      }}
    >
      {KEYS.map((key) => {
        const color = lookup(colors, key.led);
        const binding = bindingLabels?.get(key.matrix);
        const active = selected === key.led;
        return (
          <button
            key={key.id}
            type="button"
            disabled={readOnly && !onKeyClick}
            onClick={onKeyClick ? () => onKeyClick(key) : undefined}
            className={`kb-key ${active ? 'is-selected' : ''} ${binding ? 'has-binding' : ''}`}
            title={`${key.label} · LED ${key.led}${binding ? ` · ${binding}` : ''}`}
            style={{
              left: key.x * UNIT + GAP / 2,
              top: key.y * ROW_HEIGHT + GAP / 2,
              width: key.w * UNIT - GAP,
              height: ROW_HEIGHT - GAP,
              ...(color
                ? { background: color, borderColor: 'rgba(255,255,255,0.22)' }
                : {}),
            }}
          >
            <span className="kb-label">{key.label}</span>
            {binding ? <span className="kb-binding">{binding}</span> : null}
          </button>
        );
      })}
      <span className="kb-knob" aria-hidden="true" />
    </div>
  );
}
