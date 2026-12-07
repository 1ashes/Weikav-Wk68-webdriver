import { useEffect, useRef, useState } from 'react';
import { useWk68 } from './lib/useWk68';
import { Connect } from './components/Connect';
import { Lighting } from './components/Lighting';
import { Keymap } from './components/Keymap';
import { Macros } from './components/Macros';
import { Lab } from './components/Lab';
import { WpmTester } from './components/WpmTester';
import weikavLogo from './assets/weikav-logo.png';

const NAV = [
  { id: 'lighting', label: 'Lighting', hint: 'Effects & per-key' },
  { id: 'keymap', label: 'Keymap', hint: 'Remap keys' },
  { id: 'macros', label: 'Macros', hint: 'Sequences' },
  { id: 'wpm', label: 'WPM Tester', hint: 'Typing practice' },
] as const;

type ViewId = (typeof NAV)[number]['id'] | 'tools';

const BACKUP_PROMPT_DISMISSED_KEY = 'wk68-web:backup-prompt-dismissed';
const THEMES = [
  { id: 'walnut', label: 'Walnut · dark' },
  { id: 'linen', label: 'Linen · light' },
  { id: 'midnight', label: 'Midnight blue · dark' },
  { id: 'steel', label: 'Steel blue · light' },
  { id: 'oxblood', label: 'Oxblood · dark' },
  { id: 'rosewood', label: 'Rosewood · light' },
] as const;

type ThemeId = (typeof THEMES)[number]['id'];
type FontMode = 'default' | 'minecraft';

function isThemeId(value: string): value is ThemeId {
  return THEMES.some((option) => option.id === value);
}

function Icon({ name }: { name: 'lighting' | 'keymap' | 'macros' | 'wpm' | 'tools' | 'plug' | 'demo' }) {
  const common = {
    width: 18,
    height: 18,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  if (name === 'lighting') {
    return (
      <svg {...common}>
        <path d="M9 18h6M10 21h4" />
        <path d="M12 3a6 6 0 0 0-3.5 10.9c.6.4.9 1 .9 1.6V16h5.2v-.5c0-.6.3-1.2.9-1.6A6 6 0 0 0 12 3Z" />
      </svg>
    );
  }
  if (name === 'keymap') {
    return (
      <svg {...common}>
        <rect x="2.5" y="6" width="19" height="12" rx="2" />
        <path d="M6 9.5h.01M9.5 9.5h.01M13 9.5h.01M16.5 9.5h.01M6 13h.01M9.5 13h.01M13 13h.01M16.5 13h.01M7.5 16h9" />
      </svg>
    );
  }
  if (name === 'macros') {
    return (
      <svg {...common}>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="m9 9 6 3-6 3V9Z" />
      </svg>
    );
  }
  if (name === 'wpm') {
    return (
      <svg {...common}>
        <path d="M3 18h18M5 15l4-6 4 4 6-8" />
        <path d="M16 5h3v3" />
      </svg>
    );
  }
  if (name === 'tools') {
    return (
      <svg {...common}>
        <path d="M14.5 6.5a3.5 3.5 0 0 0 4.6 4.6L20 20l-2 1-8.5-8.5a4.5 4.5 0 1 1-1.4-1.4L12 15" />
      </svg>
    );
  }
  if (name === 'demo') {
    return (
      <svg {...common}>
        <path d="M5 5h14v14H5z" />
        <path d="m10 9 5 3-5 3V9Z" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M9 3v6M15 3v6" />
      <path d="M7 9h10v4a5 5 0 0 1-10 0V9Z" />
      <path d="M12 18v3" />
    </svg>
  );
}

export default function App() {
  const session = useWk68();
  const [view, setView] = useState<ViewId>('lighting');
  const [theme, setTheme] = useState<ThemeId>(() => {
    const saved = window.localStorage.getItem('wk68-web:theme');
    if (saved === 'light') return 'linen';
    if (saved === 'dark') return 'walnut';
    return saved && isThemeId(saved) ? saved : 'walnut';
  });
  const [fontMode, setFontMode] = useState<FontMode>(() =>
    window.localStorage.getItem('wk68-web:font') === 'minecraft' ? 'minecraft' : 'default',
  );
  const [musicSource, setMusicSource] = useState<string | null>(null);
  const [musicFileName, setMusicFileName] = useState<string | null>(null);
  const [musicPlaying, setMusicPlaying] = useState(false);
  const [musicError, setMusicError] = useState<string | null>(null);
  const [backupPromptDismissed, setBackupPromptDismissed] = useState(
    () => window.localStorage.getItem(BACKUP_PROMPT_DISMISSED_KEY) === 'true',
  );
  const backupPromptButtonRef = useRef<HTMLButtonElement>(null);
  const musicAudioRef = useRef<HTMLAudioElement>(null);

  const connected = session.status === 'connected' || session.status === 'demo';
  const showBackupPrompt = session.status === 'connected' && !backupPromptDismissed;

  const connectToDevice = () => {
    setView('lighting');
    void session.connect();
  };

  const connectDemo = () => {
    setView('lighting');
    session.connectDemo();
  };

  const dismissBackupPrompt = () => {
    window.localStorage.setItem(BACKUP_PROMPT_DISMISSED_KEY, 'true');
    setBackupPromptDismissed(true);
  };

  const playLocalMusic = async () => {
    const audio = musicAudioRef.current;
    if (!audio || !musicSource) return;
    setMusicError(null);
    try {
      await audio.play();
    } catch {
      setMusicError('Playback could not start. Try another audio file.');
    }
  };

  const pauseLocalMusic = () => musicAudioRef.current?.pause();

  const stopLocalMusic = () => {
    const audio = musicAudioRef.current;
    if (!audio) return;
    audio.pause();
    audio.currentTime = 0;
  };

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme =
      theme === 'linen' || theme === 'steel' || theme === 'rosewood' ? 'light' : 'dark';
    window.localStorage.setItem('wk68-web:theme', theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.font = fontMode;
    window.localStorage.setItem('wk68-web:font', fontMode);
  }, [fontMode]);

  useEffect(() => {
    if (!musicSource) return;
    return () => URL.revokeObjectURL(musicSource);
  }, [musicSource]);

  useEffect(() => {
    if (showBackupPrompt) backupPromptButtonRef.current?.focus();
  }, [showBackupPrompt]);

  useEffect(() => {
    if (!connected) return;
    const onError = (event: ErrorEvent) => session.notify(event.message, 'error');
    window.addEventListener('error', onError);
    return () => window.removeEventListener('error', onError);
  }, [connected, session]);

  const statusPill = () => {
    if (session.status === 'connected') {
      return (
        <span className="status-pill is-live" title={session.deviceName}>
          <span className="status-dot" />
          {session.model?.name ?? 'Connected'}
        </span>
      );
    }
    if (session.status === 'demo') {
      return (
        <span className="status-pill is-demo">
          <span className="status-dot" />
          Demo mode
        </span>
      );
    }
    if (session.status === 'connecting') {
      return (
        <span className="status-pill is-busy">
          <span className="spinner small" />
          Connecting…
        </span>
      );
    }
    return (
      <span className="status-pill">
        <span className="status-dot" />
        Not connected
      </span>
    );
  };

  const connectionLabel =
    session.status === 'connected'
      ? session.model?.name ?? 'Connected'
      : session.status === 'demo'
        ? 'Demo mode'
        : session.status === 'connecting'
          ? 'Connecting'
          : 'Not connected';

  return (
    <div className="app">
      <aside className="sidebar">
        <button type="button" className="brand" onClick={() => setView('lighting')}>
          <span className="brand-mark">
            <img src={weikavLogo} alt="" aria-hidden="true" />
          </span>
          <span className="brand-text">
            <strong>WK68</strong>
            <span>web configurator</span>
          </span>
        </button>

        <div className="side-block">
          <span className="side-label">Configure</span>
          <nav className="side-nav" aria-label="Sections">
            {NAV.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${view === item.id ? 'is-active' : ''}`}
                disabled={!connected && item.id !== 'wpm'}
                onClick={() => setView(item.id)}
                title={item.hint}
              >
                <Icon name={item.id} />
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
        </div>

        {view !== 'wpm' ? (
          <details className="music-player">
            <summary>Take me back to the old times</summary>
            <p className="music-player-note">Choose a local audio file. It stays in this browser.</p>
            <label className="music-file-picker">
              <span>{musicFileName ? 'Change audio file' : 'Choose audio file'}</span>
              <input
                type="file"
                accept="audio/*"
                aria-label="Choose a local audio file"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (!file) return;
                  if (file.type && !file.type.startsWith('audio/')) {
                    setMusicError('Choose an audio file.');
                    return;
                  }
                  musicAudioRef.current?.pause();
                  setMusicSource(URL.createObjectURL(file));
                  setMusicFileName(file.name);
                  setMusicPlaying(false);
                  setMusicError(null);
                }}
              />
            </label>
            <p className="music-file-name" aria-live="polite" title={musicFileName ?? undefined}>
              {musicFileName ?? 'No file selected'}
            </p>
            <div className="music-controls" role="group" aria-label="Audio playback controls">
              <button
                type="button"
                className="button ghost small"
                disabled={!musicSource || musicPlaying}
                onClick={() => void playLocalMusic()}
              >
                Play
              </button>
              <button
                type="button"
                className="button ghost small"
                disabled={!musicSource || !musicPlaying}
                onClick={pauseLocalMusic}
              >
                Pause
              </button>
              <button
                type="button"
                className="button ghost small"
                disabled={!musicSource}
                onClick={stopLocalMusic}
              >
                Stop
              </button>
            </div>
            {musicError ? <p className="music-error" role="alert">{musicError}</p> : null}
            <audio
              ref={musicAudioRef}
              src={musicSource ?? undefined}
              preload="none"
              onPlay={() => setMusicPlaying(true)}
              onPause={() => setMusicPlaying(false)}
              onEnded={() => setMusicPlaying(false)}
              onError={() => {
                setMusicPlaying(false);
                setMusicError('This audio file could not be played. Choose another file.');
              }}
            />
          </details>
        ) : null}

        <div className="side-spacer" />

        <div className="backup-entry">
          <button
            type="button"
            className={`tool-link backup-link ${view === 'tools' ? 'is-active' : ''}`}
            disabled={!connected}
            onClick={() => setView('tools')}
          >
            <Icon name="tools" />
            <span>Backup &amp; tools</span>
          </button>
          <p>Backup recommended · optional</p>
        </div>

        <div className="side-block side-device">
          <span className="side-label">Device</span>
          <div className="side-status">{statusPill()}</div>
          {connected ? (
            <button type="button" className="button ghost small" onClick={() => void session.disconnect()}>
              Disconnect
            </button>
          ) : (
            <>
              <button
                type="button"
                className="button primary small"
                onClick={connectToDevice}
                disabled={session.status === 'connecting' || !session.supported}
              >
                <Icon name="plug" />
                {session.status === 'connecting' ? 'Connecting…' : 'Connect'}
              </button>
              <button type="button" className="side-demo" onClick={connectDemo}>
                <Icon name="demo" />
                Try demo mode
              </button>
            </>
          )}
        </div>

        <div className="side-foot">
          <div className="font-mode-control">
            <span>Font</span>
            <button
              type="button"
              className="font-mode-button"
              aria-label="Minecraft font"
              aria-pressed={fontMode === 'minecraft'}
              onClick={() => setFontMode((current) => (current === 'minecraft' ? 'default' : 'minecraft'))}
            >
              <span>{fontMode === 'minecraft' ? 'Minecraft' : 'Default'}</span>
              <span className="font-mode-switch" aria-hidden="true"><span /></span>
            </button>
          </div>
          <label className="theme-picker">
            <span>Appearance</span>
            <select
              value={theme}
              onChange={(event) => {
                if (isThemeId(event.target.value)) setTheme(event.target.value);
              }}
            >
              {THEMES.map((option) => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </select>
          </label>
          <p className="side-meta">
            Unofficial community tool · MIT
            <br />
            USB · 2.4 GHz receiver
          </p>
        </div>
      </aside>

      <div className="shell">
        <div className="alpha-notice" role="note">
          <span>ALPHA</span>
          <p>Early development software. Backups are optional, but recommended before editing.</p>
        </div>
        <section className="device-summary" aria-label="Keyboard status">
          <div className="device-summary-item">
            <span>Connection</span>
            <strong className={connected ? 'is-connected' : ''}>{connectionLabel}</strong>
            {session.status === 'connected' && session.deviceName ? (
              <small title={session.deviceName}>{session.deviceName}</small>
            ) : null}
          </div>
          <div className="device-summary-item">
            <span>Battery</span>
            <strong>Not reported</strong>
            <small>This device protocol does not report battery level.</small>
          </div>
          <div className="device-summary-item">
            <span>Keyboard layout</span>
            <strong>WK68 · 65%</strong>
            <small>66 keys · rotary knob</small>
          </div>
        </section>
        <main className="app-main">
          {view === 'wpm' ? (
            <WpmTester onExit={() => setView('lighting')} />
          ) : connected ? (
            <>
              {view === 'lighting' ? <Lighting session={session} /> : null}
              {view === 'keymap' ? <Keymap session={session} /> : null}
              {view === 'macros' ? <Macros session={session} /> : null}
              {view === 'tools' ? <Lab session={session} /> : null}
            </>
          ) : (
            <Connect session={session} onConnect={connectToDevice} onDemo={connectDemo} />
          )}
        </main>
        {view !== 'wpm' ? (
          <footer className="app-footer">
            <a
              className="button ghost small"
              href="https://github.com/1ashes/Weikav-Wk68-webdriver"
              target="_blank"
              rel="noreferrer"
            >
              Source code
            </a>
            <p>Made with OpenCode and GitHub Copilot</p>
          </footer>
        ) : null}
      </div>

      {showBackupPrompt ? (
        <div
          className="modal-backdrop backup-reminder-backdrop"
          role="presentation"
          onKeyDown={(event) => {
            if (event.key === 'Escape') event.preventDefault();
            if (event.key !== 'Tab') return;
            const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
            const first = buttons[0];
            const last = buttons[buttons.length - 1];
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault();
              last?.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first?.focus();
            }
          }}
        >
          <section
            className="modal backup-reminder-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="backup-reminder-title"
            aria-describedby="backup-reminder-description"
          >
            <h2 id="backup-reminder-title">A backup is recommended</h2>
            <p id="backup-reminder-description">
              Save the keyboard&apos;s current settings for recovery. Backing up is optional—you can continue now and
              create one later from Backup &amp; tools.
            </p>
            <div className="modal-actions">
              <button
                ref={backupPromptButtonRef}
                type="button"
                className="button primary"
                onClick={() => {
                  dismissBackupPrompt();
                  setView('tools');
                }}
              >
                Back up now
              </button>
              <button type="button" className="button ghost" onClick={dismissBackupPrompt}>
                OK, do it later
              </button>
              <button type="button" className="button ghost" onClick={() => void session.disconnect()}>
                Disconnect
              </button>
            </div>
          </section>
        </div>
      ) : null}

      <div className="toasts" aria-live="polite">
        {session.toasts.map((toast) => (
          <button
            key={toast.id}
            type="button"
            className={`toast toast-${toast.kind}`}
            onClick={() => session.dismissToast(toast.id)}
          >
            <span className="toast-icon">
              {toast.kind === 'success' ? '✓' : toast.kind === 'error' ? '!' : 'i'}
            </span>
            <span>{toast.message}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
