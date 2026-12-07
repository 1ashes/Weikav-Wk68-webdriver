import { useEffect, useState } from 'react';
import { Keyboard } from './Keyboard';
import { hexToRgb, rgbCss, rgbToHex } from '../lib/color';
import type { Session } from '../lib/useWk68';
import {
  BOTTOM_COLORS,
  BOTTOM_MODES,
  EFFECTS,
  EFFECT_COLOR_SLOTS,
  parseConfig,
  type BottomState,
} from '../protocol/wk68';
import { KEYS, KEYBOARD_HEIGHT, KEYBOARD_WIDTH, LED_COUNT, type KeyDef } from '../protocol/layout';

interface LightingProps {
  session: Session;
}

const BOTTOM_RGB: Array<[number, number, number]> = [
  [255, 60, 60],
  [60, 230, 120],
  [70, 120, 255],
  [255, 210, 60],
  [60, 225, 235],
  [235, 70, 220],
  [255, 255, 255],
];

const MODE_COLOR_PRESETS: Array<[string, string]> = [
  ['Red', '#ff0000'],
  ['Green', '#00ff00'],
  ['Blue', '#0000ff'],
  ['Yellow', '#ffff00'],
  ['Cyan', '#00ffff'],
  ['Magenta', '#ff00ff'],
  ['White', '#ffffff'],
];

const DEFAULT_BOTTOM: BottomState = {
  mode: 3,
  color: 6,
  brightness: 4,
  speed: 0,
  multicolor: false,
};

const POSITIONS = new Map<number, { x: number; y: number }>(
  KEYS.map((key) => [key.led, { x: key.x + key.w / 2, y: key.y + 0.5 }]),
);

const TAU = Math.PI * 2;

const fract = (value: number) => value - Math.floor(value);
const hash = (value: number) => fract(Math.sin(value * 127.1) * 43758.5453);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const hsl = (hue: number, saturation: number, lightness: number) =>
  `hsl(${((hue % 360) + 360) % 360} ${clamp(saturation, 0, 100)}% ${clamp(lightness, 0, 92)}%)`;

function colorHue(hex: string): { hue: number; saturation: number } {
  const { r: red, g: green, b: blue } = hexToRgb(hex);
  const r = red / 255;
  const g = green / 255;
  const b = blue / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let hue = 0;
  if (delta !== 0) {
    if (max === r) hue = 60 * (((g - b) / delta) % 6);
    else if (max === g) hue = 60 * ((b - r) / delta + 2);
    else hue = 60 * ((r - g) / delta + 4);
  }
  const lightness = (max + min) / 2;
  const saturation = delta === 0 ? 0 : (delta / (1 - Math.abs(2 * lightness - 1))) * 100;
  return { hue, saturation };
}

function effectPreviewColors(
  effectId: number,
  effectColor: string,
  perKey: Uint8Array,
  phase: number,
  brightness: number,
  speed: number,
): Record<number, string> {
  const result: Record<number, string> = {};
  if (effectId === 0) return result;

  if (effectId === 21) {
    for (let led = 1; led < LED_COUNT; led++) {
      const offset = led * 3;
      const r = perKey[offset] ?? 0;
      const g = perKey[offset + 1] ?? 0;
      const b = perKey[offset + 2] ?? 0;
      if (r + g + b > 12) result[led] = rgbCss(r, g, b);
    }
    return result;
  }

  if (effectId === 1) {
    for (let led = 1; led < LED_COUNT; led++) result[led] = effectColor;
    return result;
  }

  const rate = 0.35 + speed * 0.32;
  const t = phase * rate;
  const level = 26 + brightness * 6;
  const selectedColor = colorHue(effectColor);

  for (let led = 1; led < LED_COUNT; led++) {
    const pos = POSITIONS.get(led) ?? { x: led % 15, y: Math.floor(led / 15) };
    const nx = pos.x / KEYBOARD_WIDTH;
    const ny = pos.y / KEYBOARD_HEIGHT;
    const dx = pos.x - KEYBOARD_WIDTH / 2;
    const dy = (pos.y - KEYBOARD_HEIGHT / 2) * 1.8;
    const dist = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    const seed = hash(led);
    let hue = 30;
    let sat = 70;
    let light = level;

    switch (effectId) {
      case 2: {
        hue = (t * 24) % 360;
        sat = 58;
        light = level + 12 + Math.sin(t + seed) * 14;
        break;
      }
      case 3: {
        hue = led * 11 + t * 90;
        sat = 82;
        light = level + 4;
        break;
      }
      case 4: {
        const wave = Math.max(0, Math.sin(dist * 0.65 - t * 2.6));
        hue = dist * 4 + t * 30;
        sat = 85;
        light = level - 4 + wave ** 3 * 34;
        break;
      }
      case 5: {
        const drop = Math.max(0, Math.sin(t * 1.7 + seed * TAU));
        hue = 188 + seed * 50;
        sat = 72;
        light = level - 8 + drop ** 8 * 52;
        break;
      }
      case 6: {
        hue = (angle * 180) / Math.PI + t * 55;
        sat = 84;
        light = level + Math.cos(angle * 2 + t) * 5;
        break;
      }
      case 7: {
        const ripple = Math.max(0, Math.sin(dist * 1.1 - t * 2.2));
        hue = 30 + dist * 1.6;
        sat = 76;
        light = level - 6 + ripple ** 4 * 40;
        break;
      }
      case 8: {
        const twinkle = Math.max(0, Math.sin(t * 1.5 + seed * TAU * 2));
        hue = 42 + seed * 24;
        sat = 62;
        light = level - 4 + twinkle ** 10 * 55;
        break;
      }
      case 10: {
        const head = (t * 7) % LED_COUNT;
        const tail = (led - head + LED_COUNT) % LED_COUNT;
        hue = 105;
        sat = 72;
        light = tail < 5 ? level + 34 - tail * 6 : level - 10;
        break;
      }
      case 11: {
        const band = (Math.sin(nx * 15 + t * 4) + Math.sin(ny * 9 - t * 3)) / 2;
        hue = 268 + band * 40;
        sat = 85;
        light = level - 2 + ((band + 1) / 2) * 28;
        break;
      }
      case 12: {
        const pulse = Math.max(0, Math.sin(t * 2 + seed * TAU * 3));
        hue = 4 + seed * 24;
        sat = 88;
        light = level - 10 + pulse ** 8 * 56;
        break;
      }
      case 13: {
        const wave = (Math.sin(nx * 16 + t * 4) + 1) / 2;
        hue = 190 + wave * 30;
        sat = 78;
        light = level + wave * 26;
        break;
      }
      case 15: {
        const arms = (Math.sin(angle * 4 + t * 3) + 1) / 2;
        hue = 38 + arms * 24;
        sat = 72;
        light = level + arms * 30;
        break;
      }
      case 16: {
        hue = ny * 260 + t * 35;
        sat = 82;
        light = level + 10 + Math.sin(ny * 12 - t * 3) * 8;
        break;
      }
      case 17: {
        const bloom = Math.max(0, Math.sin(dist * 0.9 - t * 1.8));
        hue = 328;
        sat = 74;
        light = level - 6 + bloom ** 3 * 40;
        break;
      }
      default:
        break;
    }

    result[led] = hsl(selectedColor.hue + hue - 30, Math.min(selectedColor.saturation, sat), light);
  }
  return result;
}

export function Lighting({ session }: LightingProps) {
  const cfg = session.configState;
  const [effectId, setEffectId] = useState(cfg?.effectId ?? 1);
  const [brightness, setBrightness] = useState(cfg?.brightness ?? 4);
  const [speed, setSpeed] = useState(cfg?.speed ?? 0);
  const [bottom, setBottom] = useState<BottomState>(cfg?.bottom ?? DEFAULT_BOTTOM);
  const [modeColors, setModeColors] = useState<Record<number, string>>({});
  const [colorDraft, setColorDraft] = useState<string | null>(null);
  const [colors, setColors] = useState<Uint8Array>(() => new Uint8Array(LED_COUNT * 3));
  const [perKeyDirty, setPerKeyDirty] = useState(false);
  const [paintColor, setPaintColor] = useState('#b5835c');
  const [erasing, setErasing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState(0);
  const [seenConfig, setSeenConfig] = useState<Uint8Array | null>(null);
  const [seenPerKey, setSeenPerKey] = useState<Uint8Array | null>(null);

  // The session is an external store, so sync its latest config/per-key data
  // into the editable local state when a new read or write replaces it. This
  // runs during render instead of in an effect, so the first frame already
  // shows the device values.
  if (session.config && session.config !== seenConfig) {
    setSeenConfig(session.config);
    const next = parseConfig(session.config);
    setEffectId(next.effectId);
    setBrightness(next.brightness);
    setSpeed(next.speed);
    setBottom(next.bottom);
  }

  if (session.perKey && session.perKey !== seenPerKey) {
    setSeenPerKey(session.perKey);
    setColors(Uint8Array.from(session.perKey));
  }

  const colorForEffect = (id: number) =>
    modeColors[id] ??
    (session.effectColors[id]
      ? rgbToHex(session.effectColors[id].r, session.effectColors[id].g, session.effectColors[id].b)
      : '#f4e8d8');
  const modeColor = colorForEffect(effectId);
  const canSetModeColor = EFFECT_COLOR_SLOTS[effectId] != null;

  const setModeColor = (id: number, color: string) => {
    setModeColors((previous) => ({ ...previous, [id]: color }));
  };

  const animated = effectId !== 0 && effectId !== 1 && effectId !== 21;
  const frameTime = 105;

  useEffect(() => {
    if (!animated) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => setPhase((value) => value + 0.18), frameTime);
    return () => window.clearInterval(timer);
  }, [animated]);

  useEffect(() => {
    if (!canSetModeColor) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'PageUp') return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      event.preventDefault();
      const currentIndex = MODE_COLOR_PRESETS.findIndex(([, color]) => color === modeColor.toLowerCase());
      const nextIndex = (currentIndex + 1) % MODE_COLOR_PRESETS.length;
      const [, nextColor] = MODE_COLOR_PRESETS[nextIndex];
      setColorDraft(null);
      setModeColor(effectId, nextColor);
      void session.applyLighting({
        effectId,
        brightness,
        speed,
        bottom,
        effectColor: hexToRgb(nextColor),
      }).catch(() => {
        /* surfaced by the session */
      });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bottom, brightness, canSetModeColor, effectId, modeColor, session, speed]);

  const previewColors = effectPreviewColors(effectId, modeColor, colors, phase, brightness, speed);

  const bottomRgb = BOTTOM_RGB[bottom.color] ?? [255, 255, 255];
  const bottomAnimated = bottom.mode === 1 || bottom.mode === 2;
  const bottomStyle = bottom.mode === 0
    ? { opacity: 0.12 }
    : bottomAnimated
      ? {
          background:
            'linear-gradient(90deg, #ff4d6d, #ffd166, #4ade80, #38bdf8, #a78bfa, #ff4d6d)',
          opacity: Math.max(0.25, bottom.brightness / 4),
        }
      : {
          background: rgbCss(...bottomRgb),
          opacity: Math.max(0.2, bottom.brightness / 4),
        };

  const selectEffect = (id: number) => {
    setEffectId(id);
    setColorDraft(null);
    setPhase(0);
    const slot = cfg?.effectSettings[id];
    const nextBrightness = slot?.brightness ?? brightness;
    const nextSpeed = slot?.speed ?? speed;
    setBrightness(nextBrightness);
    setSpeed(nextSpeed);

    // Effects apply as soon as they are picked — waiting for "Apply" made the
    // modes look broken on hardware. Sliders and the bottom light still need
    // an explicit apply, so only the effect fields are patched here.
    void session
      .applyLighting(
        {
          effectId: id,
          brightness: nextBrightness,
          speed: nextSpeed,
          effectColor: EFFECT_COLOR_SLOTS[id] != null ? hexToRgb(colorForEffect(id)) : undefined,
          // Custom per-key reflects the buffer shown in the painter, including
          // edits that have not been written yet.
          perKey: id === 21 ? colors : undefined,
        },
        { quiet: true },
      )
      .catch(() => {
        /* surfaced by the session */
      });
  };

  const paintKey = (key: KeyDef) => {
    const rgb = hexToRgb(erasing ? '#000000' : paintColor);
    setColors((previous) => {
      const next = Uint8Array.from(previous);
      const offset = key.led * 3;
      if (next[offset] === rgb.r && next[offset + 1] === rgb.g && next[offset + 2] === rgb.b) return previous;
      next[offset] = rgb.r;
      next[offset + 1] = rgb.g;
      next[offset + 2] = rgb.b;
      return next;
    });
    setPerKeyDirty(true);
    if (effectId !== 21) setEffectId(21);
  };

  const fillAll = () => {
    const rgb = hexToRgb(erasing ? '#000000' : paintColor);
    setColors((previous) => {
      const next = Uint8Array.from(previous);
      for (let led = 0; led < LED_COUNT; led++) {
        next[led * 3] = rgb.r;
        next[led * 3 + 1] = rgb.g;
        next[led * 3 + 2] = rgb.b;
      }
      return next;
    });
    setPerKeyDirty(true);
    setEffectId(21);
  };

  const clearAll = () => {
    setColors(new Uint8Array(LED_COUNT * 3));
    setPerKeyDirty(true);
    setEffectId(21);
  };

  const apply = async () => {
    setBusy(true);
    try {
      await session.applyLighting({
        effectId,
        brightness,
        speed,
        bottom,
        effectColor: canSetModeColor ? hexToRgb(colorForEffect(effectId)) : undefined,
        perKey: perKeyDirty || effectId === 21 ? colors : undefined,
      });
      setPerKeyDirty(false);
    } catch {
      /* the session already surfaced the error */
    } finally {
      setBusy(false);
    }
  };

  const applyPerKey = async () => {
    setBusy(true);
    try {
      await session.applyLighting({ effectId: 21, brightness, speed, bottom, perKey: colors });
      setEffectId(21);
      setPerKeyDirty(false);
    } catch {
      /* surfaced by the session */
    } finally {
      setBusy(false);
    }
  };

  const selectedEffect = EFFECTS.find((effect) => effect.id === effectId);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Lighting</h1>
          <p className="muted">
            {selectedEffect?.name ?? `Effect ${effectId}`} · brightness {brightness}/4 · speed {speed}/4
            {perKeyDirty ? <span className="unsaved"> · unsaved per-key edits</span> : null}
          </p>
        </div>
        <div className="head-actions">
          <button type="button" className="button ghost" onClick={() => void session.refreshConfig()}>
            Reload
          </button>
          <button type="button" className="button primary" onClick={() => void apply()} disabled={busy}>
            {busy ? <span className="spinner" /> : null}
            Apply lighting
          </button>
        </div>
      </header>

      {session.lightingWarning ? (
        <p className="banner warn">
          <strong>The keyboard did not apply the last lighting write.</strong> {session.lightingWarning}
        </p>
      ) : null}

      <div className="lighting-grid">
        <div className="stack">
          <section className="card">
            <div className="card-head">
              <div>
                <h2>Key effect</h2>
                <p className="muted small">Picked effects are written immediately.</p>
              </div>
              <span className="badge confirmed">Confirmed protocol</span>
            </div>
            <div className="effect-grid">
              {EFFECTS.map((effect) => (
                <button
                  key={effect.id}
                  type="button"
                  className={`effect-tile ${effectId === effect.id ? 'is-active' : ''}`}
                  onClick={() => selectEffect(effect.id)}
                >
                  <span>{effect.name}</span>
                </button>
              ))}
            </div>
            <div className="slider-row">
              <label>
                <span>Brightness</span>
                <input
                  type="range"
                  min={1}
                  max={4}
                  step={1}
                  value={brightness}
                  disabled={effectId === 0}
                  onChange={(event) => setBrightness(Number(event.target.value))}
                />
                <output>{brightness}/4</output>
              </label>
              <label>
                <span>Speed</span>
                <input
                  type="range"
                  min={0}
                  max={4}
                  step={1}
                  value={speed}
                  disabled={effectId === 0 || effectId === 1}
                  onChange={(event) => setSpeed(Number(event.target.value))}
                />
                <output>{speed}/4</output>
              </label>
            </div>

            <div className="static-row">
              <span className="static-label">Mode colour</span>
              <input
                type="color"
                className="color-input"
                value={modeColor}
                disabled={!canSetModeColor}
                onChange={(event) => {
                  const color = event.target.value;
                  setColorDraft(null);
                  setModeColor(effectId, color);
                  void session.applyLighting({
                    effectId,
                    brightness,
                    speed,
                    bottom,
                    effectColor: hexToRgb(color),
                  }).catch(() => {
                    /* surfaced by the session */
                  });
                }}
              />
              <input
                type="text"
                className="text-input mono"
                value={colorDraft ?? modeColor}
                disabled={!canSetModeColor}
                onChange={(event) => {
                  const value = event.target.value.trim();
                  setColorDraft(value);
                  if (/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value)) {
                    setModeColor(effectId, value);
                    void session.applyLighting({
                      effectId,
                      brightness,
                      speed,
                      bottom,
                      effectColor: hexToRgb(value),
                    }).catch(() => {
                      /* surfaced by the session */
                    });
                  }
                }}
                onBlur={() => {
                  if (colorDraft && !/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(colorDraft)) {
                    setColorDraft(null);
                  }
                }}
              />
              <div className="fixed-color-presets" aria-label="Effect colour presets">
                {MODE_COLOR_PRESETS.map(([name, color]) => (
                  <button
                    key={name}
                    type="button"
                    className={`fixed-color-swatch ${modeColor.toLowerCase() === color ? 'is-active' : ''}`}
                    style={{ background: color }}
                    title={name}
                    aria-label={`Use ${name}`}
                    disabled={!canSetModeColor}
                    onClick={() => {
                      setColorDraft(null);
                      setModeColor(effectId, color);
                      void session.applyLighting({
                        effectId,
                        brightness,
                        speed,
                        bottom,
                        effectColor: hexToRgb(color),
                      }).catch(() => {
                        /* surfaced by the session */
                      });
                    }}
                  />
                ))}
              </div>
            </div>
            <p className="hint">
              Select a key effect, then choose its colour. The picker applies to that effect’s firmware colour-table slot.
            </p>
          </section>

          <section className="card">
            <div className="card-head">
              <h2>Bottom light</h2>
              <span className="badge confirmed">Confirmed protocol</span>
            </div>
            <div className="form-grid">
              <label className="field">
                <span>Mode</span>
                <select
                  value={bottom.mode}
                  onChange={(event) =>
                    setBottom((previous) => ({ ...previous, mode: Number(event.target.value) }))
                  }
                >
                  {BOTTOM_MODES.map((mode, index) => (
                    <option key={mode} value={index}>
                      {mode}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Colour</span>
                <select
                  value={bottom.color}
                  onChange={(event) =>
                    setBottom((previous) => ({ ...previous, color: Number(event.target.value) }))
                  }
                  disabled={bottom.mode !== 3 && bottom.mode !== 4}
                >
                  {BOTTOM_COLORS.map((color, index) => (
                    <option key={color} value={index}>
                      {color}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Brightness</span>
                <input
                  type="range"
                  min={0}
                  max={4}
                  value={bottom.brightness}
                  onChange={(event) =>
                    setBottom((previous) => ({ ...previous, brightness: Number(event.target.value) }))
                  }
                />
                <output>{bottom.brightness}/4</output>
              </label>
              <label className="checkbox-field">
                <input
                  type="checkbox"
                  checked={bottom.multicolor}
                  onChange={(event) =>
                    setBottom((previous) => ({ ...previous, multicolor: event.target.checked }))
                  }
                />
                <span>Multicolour</span>
              </label>
            </div>
            <div className={`bottom-preview ${bottomAnimated ? 'is-animated' : ''}`}>
              <span style={bottomStyle} />
            </div>
            <p className="hint">Apply changes with “Apply lighting”.</p>
          </section>
        </div>

        <section className="card painter-card">
          <div className="card-head">
            <div>
              <h2>Live preview &amp; per-key painter</h2>
              <p className="muted small">Click a key to paint it. Painting switches the effect to Custom Per-Key.</p>
            </div>
            <span className={`badge ${perKeyDirty ? 'experimental' : 'confirmed'}`}>
              {perKeyDirty ? 'Unsaved' : 'In sync'}
            </span>
          </div>

          <div className="paint-toolbar">
            <input
              type="color"
              className="color-input"
              value={paintColor}
              onChange={(event) => setPaintColor(event.target.value)}
            />
            <input
              type="text"
              className="text-input mono narrow"
              value={paintColor}
              onChange={(event) => setPaintColor(event.target.value)}
            />
            <div className="segmented">
              <button
                type="button"
                className={!erasing ? 'is-active' : ''}
                onClick={() => setErasing(false)}
              >
                Paint
              </button>
              <button type="button" className={erasing ? 'is-active' : ''} onClick={() => setErasing(true)}>
                Erase
              </button>
            </div>
            <button type="button" className="button ghost small" onClick={fillAll}>
              Fill all
            </button>
            <button type="button" className="button ghost small" onClick={clearAll}>
              Clear
            </button>
            <button
              type="button"
              className="button ghost small"
              onClick={() => void session.refreshPerKey()}
              title="Reads the per-key block with command 0x86 (best effort)"
            >
              Read from keyboard
            </button>
          </div>

          <div className="keyboard-wrap">
            <Keyboard colors={previewColors} onKeyClick={paintKey} selected={null} />
          </div>

          <div className="painter-footer">
            <p className="hint">
              66 keys mapped to LED slots; the remaining slots cover underglow hardware. Colours are written
              as three 126-byte planes.
            </p>
            <button type="button" className="button primary" onClick={() => void applyPerKey()} disabled={busy}>
              {busy ? <span className="spinner" /> : null}
              Write per-key colours
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
