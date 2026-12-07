import type { Session } from '../lib/useWk68';
import { Keyboard } from './Keyboard';
import { EFFECTS } from '../protocol/wk68';

interface ConnectProps {
  session: Session;
  onConnect: () => void;
  onDemo: () => void;
}

const STEPS = [
  ['01', 'Connect the keyboard', 'Use the USB-C cable or plug in the 2.4 GHz receiver, then close the vendor app.'],
  ['02', 'Pick the interface', 'Choose the WK68 or receiver vendor HID device. USB IDs are not required.'],
  ['03', 'Verified before writing', 'The app checks for the 01 CA model signature first. Nothing is sent otherwise.'],
] as const;

export function Connect({ session, onConnect, onDemo }: ConnectProps) {
  const connecting = session.status === 'connecting';
  const cachedConfig = session.configState;

  return (
    <div className="connect-screen">
      <section className="connect-card">
        <div className="connect-head">
          <h1>Configure your WK68</h1>
          <p className="lede">
            Lighting, per-key colours, key remapping and macros — straight from the browser over USB-C or a
            2.4 GHz receiver that exposes the WK68 configuration interface.
          </p>
          <p className="muted platform-note">
            Works on Windows, macOS and Linux with a desktop Chromium browser that supports WebHID.
          </p>
          {session.status === 'disconnected' && cachedConfig ? (
            <p className="muted small">
              Last-known settings are cached here: {EFFECTS.find((effect) => effect.id === cachedConfig.effectId)?.name ??
                `Effect ${cachedConfig.effectId}`} · brightness {cachedConfig.brightness}/4. Connect to refresh or
              change the physical keyboard.
            </p>
          ) : null}
        </div>

        <div className="connect-board" aria-hidden="true">
          <Keyboard readOnly />
        </div>

        <div className="hero-actions">
          <button
            type="button"
            className="button primary big"
            onClick={onConnect}
            disabled={connecting}
          >
            {connecting ? <span className="spinner" /> : null}
            {connecting ? 'Connecting…' : 'Connect keyboard'}
          </button>
          <button type="button" className="button ghost big" onClick={onDemo}>
            Try demo mode
          </button>
        </div>

        {!session.supported ? (
          <p className="notice error">
            This browser does not expose WebHID. Use Chrome, Edge, Brave or Opera on Windows, macOS or Linux,
            and open the app over HTTPS or localhost.
          </p>
        ) : null}
        {session.error ? <p className="notice error">{session.error}</p> : null}

        <div className="connect-steps">
          {STEPS.map(([number, title, body]) => (
            <div key={number} className="connect-step">
              <span>{number}</span>
              <div>
                <strong>{title}</strong>
                <p>{body}</p>
              </div>
            </div>
          ))}
        </div>

        <p className="fine-print">
          Unofficial community project, not affiliated with Weikav. Writes are guarded by the 01 CA model
          check and the device&apos;s 5A A5 markers. Previously authorized keyboards reconnect automatically when
          available, and settings are cached in this browser. Changes still require the keyboard to be connected;
          a full backup lives in <em>Backup &amp; tools</em>.
        </p>
      </section>

      <p className="connect-foot">Chrome · Edge · Brave · Opera · no installer · MIT licensed</p>
    </div>
  );
}
