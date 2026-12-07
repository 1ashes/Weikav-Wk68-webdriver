import { useCallback, useEffect, useRef, useState } from 'react';
import { WPM_PASSAGES } from '../data/wpmPassages';

const DURATIONS = [60, 180, 300] as const;

interface TestResult {
  wpm: number;
  accuracy: number;
  mistakes: number;
  elapsedSeconds: number;
}

interface Counts {
  correct: number;
  mistakes: number;
}

function splitSentences(passage: string): string[] {
  return passage.match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map((sentence) => sentence.trim()).filter(Boolean) ?? [passage];
}

function shuffledPassages(previousFirst?: number): number[] {
  const order = WPM_PASSAGES.map((_, index) => index);
  for (let index = order.length - 1; index > 0; index--) {
    const swap = Math.floor(Math.random() * (index + 1));
    [order[index], order[swap]] = [order[swap], order[index]];
  }
  if (order.length > 1 && order[0] === previousFirst) {
    [order[0], order[1]] = [order[1], order[0]];
  }
  return order;
}

function formatTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes}:${String(remainingSeconds).padStart(2, '0')}`;
}

export function WpmTester({ onExit }: { onExit: () => void }) {
  const [screen, setScreen] = useState<'setup' | 'typing' | 'results'>('setup');
  const [duration, setDuration] = useState<number>(60);
  const [currentPassage, setCurrentPassage] = useState('');
  const [sentenceIndex, setSentenceIndex] = useState(0);
  const [typed, setTyped] = useState('');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [result, setResult] = useState<TestResult | null>(null);

  const typingSurface = useRef<HTMLDivElement>(null);
  const startedAt = useRef(0);
  const finished = useRef(false);
  const passageOrder = useRef<number[]>([]);
  const passagePosition = useRef(0);
  const completedCounts = useRef<Counts>({ correct: 0, mistakes: 0 });
  const currentCounts = useRef<Counts>({ correct: 0, mistakes: 0 });
  const currentSentences = splitSentences(currentPassage);
  const currentSentence = currentSentences[sentenceIndex] ?? '';

  useEffect(() => {
    if (screen !== 'typing') return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [screen]);

  const finishTest = useCallback((elapsed: number) => {
    if (finished.current) return;
    finished.current = true;
    const counts = {
      correct: completedCounts.current.correct + currentCounts.current.correct,
      mistakes: completedCounts.current.mistakes + currentCounts.current.mistakes,
    };
    const attempted = counts.correct + counts.mistakes;
    const minutes = Math.max(elapsed / 60_000, 1 / 60_000);
    const nextResult: TestResult = {
      wpm: Math.round((counts.correct / 5 / minutes) * 10) / 10,
      accuracy: attempted === 0 ? 0 : Math.round((counts.correct / attempted) * 1000) / 10,
      mistakes: counts.mistakes,
      elapsedSeconds: Math.round(elapsed / 1000),
    };
    setResult(nextResult);
    setScreen('results');
  }, []);

  useEffect(() => {
    if (screen !== 'typing') return;
    const timer = window.setInterval(() => {
      const elapsed = Math.min(performance.now() - startedAt.current, duration * 1000);
      setElapsedMs(elapsed);
      if (elapsed >= duration * 1000) finishTest(elapsed);
    }, 100);
    typingSurface.current?.focus();
    return () => window.clearInterval(timer);
  }, [duration, finishTest, screen]);

  useEffect(() => {
    if (screen !== 'typing') return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        const elapsed = Math.max(1000, Math.min(performance.now() - startedAt.current, duration * 1000));
        finishTest(elapsed);
        return;
      }
      if (event.key === 'Tab') {
        event.preventDefault();
        return;
      }
      if (event.key === 'Backspace') {
        event.preventDefault();
        if (typed.length === 0) return;
        const index = typed.length - 1;
        const wasCorrect = typed[index] === currentSentence[index];
        currentCounts.current = {
          correct: currentCounts.current.correct - (wasCorrect ? 1 : 0),
          mistakes: currentCounts.current.mistakes - (wasCorrect ? 0 : 1),
        };
        setTyped(typed.slice(0, -1));
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1) return;
      event.preventDefault();
      const index = typed.length;
      const isCorrect = event.key === currentSentence[index];
      currentCounts.current = {
        correct: currentCounts.current.correct + (isCorrect ? 1 : 0),
        mistakes: currentCounts.current.mistakes + (isCorrect ? 0 : 1),
      };
      const nextTyped = typed + event.key;
      if (nextTyped.length >= currentSentence.length) {
        completedCounts.current = {
          correct: completedCounts.current.correct + currentCounts.current.correct,
          mistakes: completedCounts.current.mistakes + currentCounts.current.mistakes,
        };
        currentCounts.current = { correct: 0, mistakes: 0 };
        setTyped('');
        if (sentenceIndex + 1 < currentSentences.length) {
          setSentenceIndex(sentenceIndex + 1);
        } else {
          const lastPassage = passageOrder.current[passagePosition.current];
          let nextPosition = passagePosition.current + 1;
          if (nextPosition >= passageOrder.current.length) {
            passageOrder.current = shuffledPassages(lastPassage);
            nextPosition = 0;
          }
          passagePosition.current = nextPosition;
          setCurrentPassage(WPM_PASSAGES[passageOrder.current[nextPosition]]);
          setSentenceIndex(0);
        }
      } else {
        setTyped(nextTyped);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentPassage, currentSentence, currentSentences.length, duration, finishTest, screen, sentenceIndex, typed]);

  const startTest = () => {
    const order = shuffledPassages();
    passageOrder.current = order;
    passagePosition.current = 0;
    completedCounts.current = { correct: 0, mistakes: 0 };
    currentCounts.current = { correct: 0, mistakes: 0 };
    startedAt.current = performance.now();
    finished.current = false;
    setCurrentPassage(WPM_PASSAGES[order[0]]);
    setSentenceIndex(0);
    setTyped('');
    setElapsedMs(0);
    setResult(null);
    setScreen('typing');
  };

  if (screen === 'typing') {
    return (
      <main
        ref={typingSurface}
        className="wpm-typing-screen"
        tabIndex={0}
        aria-label="Typing test. Type the sentence. Press Escape to cancel."
      >
        <div className="wpm-typing-content">
          <div className="wpm-sentence-stack">
            {currentSentences.slice(sentenceIndex).map((sentence, visibleIndex) => {
              const isActive = visibleIndex === 0;
              const opacity = isActive ? 1 : Math.max(0.15, 1 - (visibleIndex + 1) * 0.1);
              return (
                <p
                  key={`${currentPassage}-${sentenceIndex + visibleIndex}`}
                  className={`wpm-passage ${isActive ? 'is-active' : 'is-upcoming'}`}
                  style={{ opacity }}
                  aria-label={isActive ? currentSentence : undefined}
                  aria-hidden={!isActive}
                >
                  {isActive ? (
                    <>
                      {Array.from(currentSentence, (character, index) => {
                        const state = index >= typed.length ? 'wpm-untyped' : typed[index] === character ? 'wpm-correct' : 'wpm-incorrect';
                        return (
                          <span
                            key={`${currentPassage}-${sentenceIndex}-${index}`}
                            className={`${state} ${index === typed.length ? 'wpm-current' : ''}`}
                            aria-hidden="true"
                          >
                            {character}
                          </span>
                        );
                      })}
                      {typed.length === currentSentence.length ? <span className="wpm-current wpm-caret" aria-hidden="true" /> : null}
                    </>
                  ) : sentence}
                </p>
              );
            })}
          </div>
          <p className="wpm-escape-hint">
            Press <span>Esc</span> to end the test
          </p>
        </div>
        <span className="sr-only">
          {Math.ceil((duration * 1000 - elapsedMs) / 1000)} seconds remaining
        </span>
      </main>
    );
  }

  return (
    <section className="wpm-page">
      <header className="wpm-page-head">
        <button type="button" className="button ghost small" onClick={onExit}>
          Back to configurator
        </button>
        <h1>WPM Tester</h1>
        <p className="muted">Fifteen original passages, shuffled for each test. Sentences reveal as you type; no keyboard connection required.</p>
      </header>

      <div className="wpm-dashboard">
        <section className="wpm-test-panel">
          {screen === 'setup' ? (
            <>
              <h2>Choose your time</h2>
              <div className="wpm-duration-options" role="group" aria-label="Test duration">
                {DURATIONS.map((seconds) => (
                  <button
                    key={seconds}
                    type="button"
                    className={`wpm-duration ${duration === seconds ? 'is-selected' : ''}`}
                    aria-pressed={duration === seconds}
                    onClick={() => setDuration(seconds)}
                  >
                    {seconds / 60} {seconds === 60 ? 'minute' : 'minutes'}
                  </button>
                ))}
              </div>
              <p className="muted small">Type each sentence to reveal the next. Press Esc to end early and see your results.</p>
              <button type="button" className="button primary wpm-start" onClick={startTest}>
                Start test
              </button>
            </>
          ) : (
            <>
              <h2>Your result</h2>
              <div className="wpm-results" aria-live="polite">
                <div>
                  <strong>{result?.wpm.toFixed(1) ?? '0.0'}</strong>
                  <span>WPM</span>
                </div>
                <div>
                  <strong>{result?.accuracy.toFixed(1) ?? '0.0'}%</strong>
                  <span>Accuracy</span>
                </div>
                <div>
                  <strong>{result?.mistakes ?? 0}</strong>
                  <span>Mistakes</span>
                </div>
              </div>
              <p className="muted small">Test time: {formatTime(result?.elapsedSeconds ?? 0)}</p>
              <button type="button" className="button primary wpm-start" onClick={startTest}>
                Try again
              </button>
              <button type="button" className="button ghost" onClick={() => setScreen('setup')}>
                Change duration
              </button>
            </>
          )}
        </section>
      </div>
    </section>
  );
}
