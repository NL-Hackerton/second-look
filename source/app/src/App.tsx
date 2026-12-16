import { lazy, Suspense, useCallback, useEffect, useId, useRef, useState } from 'react';
import { LANGS } from './engine/taxonomy.ts';
import type { Drill } from './gym/index.ts';
import { useHashRoute, type Route } from './hooks.ts';
import { LANG_NAMES } from './i18n/index.ts';
import { classifier } from './model/client.ts';
import { SettingsProvider } from './components/SettingsProvider.tsx';
import { useSettings, type Settings, type TextSize } from './settings.ts';
import { stopSpeaking } from './speech.ts';

const NAV = ['check', 'practice', 'about'] as const satisfies readonly Route[];

// Screens are split so the header and navigation paint before the rule
// engine (link, phone and domain parsers) has downloaded.
const loadCheck = () => import('./screens/CheckScreen.tsx');
const loadPractice = () => import('./screens/PracticeScreen.tsx');
const loadAbout = () => import('./screens/AboutScreen.tsx');
const loadReceive = () => import('./screens/ReceiveScreen.tsx');
const CheckScreen = lazy(() => loadCheck().then((m) => ({ default: m.CheckScreen })));
const PracticeScreen = lazy(() => loadPractice().then((m) => ({ default: m.PracticeScreen })));
const AboutScreen = lazy(() => loadAbout().then((m) => ({ default: m.AboutScreen })));
const ReceiveScreen = lazy(() => loadReceive().then((m) => ({ default: m.ReceiveScreen })));
/** Drills made from checked messages that are kept (in memory only) for a share link. */
const MAX_MADE = 4;
const TEXT_SIZES: readonly TextSize[] = ['normal', 'large', 'xlarge'];

export default function App({ initialSettings }: { initialSettings?: Settings }) {
  return (
    <SettingsProvider initial={initialSettings}>
      <Shell />
    </SettingsProvider>
  );
}

function Shell() {
  const { t } = useSettings();
  const [route, navigate] = useHashRoute();
  const [drill, setDrill] = useState<Drill | null>(null);
  const [queue, setQueue] = useState<Drill[]>([]);
  const [made, setMade] = useState<Drill[]>([]);
  const mainRef = useRef<HTMLElement>(null);
  const firstRoute = useRef(true);

  // Once the first screen has painted: fetch the other screens and start
  // loading the classifier in the background.
  useEffect(() => {
    const idle = () => {
      void loadCheck();
      void loadPractice();
      void loadAbout();
      classifier.start();
    };
    if (typeof window.requestIdleCallback === 'function') {
      const handle = window.requestIdleCallback(idle, { timeout: 3000 });
      return () => window.cancelIdleCallback(handle);
    }
    const handle = window.setTimeout(idle, 1500);
    return () => window.clearTimeout(handle);
  }, []);

  // On navigation, stop speech and move focus to the new screen's heading.
  // A lazily loaded screen may not have rendered yet, and while it loads
  // Suspense keeps the old screen in the DOM but hidden (focus on it fails):
  // keep trying until a heading actually takes focus.
  useEffect(() => {
    stopSpeaking();
    if (firstRoute.current) {
      firstRoute.current = false;
      return;
    }
    window.scrollTo?.({ top: 0 });
    const main = mainRef.current;
    if (!main) return;
    const focusHeading = () =>
      [...main.querySelectorAll<HTMLElement>('h1')].some((h1) => {
        h1.focus();
        return document.activeElement === h1;
      });
    if (focusHeading()) return;
    const observer = new MutationObserver(() => {
      if (focusHeading()) observer.disconnect();
    });
    observer.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'hidden'] });
    return () => observer.disconnect();
  }, [route]);

  const practice = useCallback(
    (next: Drill) => {
      setDrill(next);
      setQueue([]);
      if (next.source === 'from_message') setMade((list) => [next, ...list.filter((d) => d.id !== next.id)].slice(0, MAX_MADE));
      navigate('practice');
    },
    [navigate],
  );

  const openShared = useCallback(
    (drills: Drill[]) => {
      setDrill(drills[0]);
      setQueue(drills.slice(1));
      navigate('practice');
    },
    [navigate],
  );

  return (
    <>
      <a className="skip-link" href="#main" onClick={(e) => {
        e.preventDefault();
        mainRef.current?.focus();
      }}>
        {t('app.skip')}
      </a>
      <Header />
      <nav className="tabs" aria-label={t('nav.label')}>
        <ul>
          {NAV.map((r) => (
            <li key={r}>
              <a href={`#/${r}`} className="tab" aria-current={route === r ? 'page' : undefined}>
                {t(`nav.${r}`)}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <main id="main" ref={mainRef} tabIndex={-1}>
        <Suspense fallback={<p className="loading">…</p>}>
          {route === 'check' && <CheckScreen onPractice={practice} />}
          {route === 'practice' && <PracticeScreen drill={drill} setDrill={setDrill} queue={queue} setQueue={setQueue} made={made} />}
          {route === 'about' && <AboutScreen />}
          {route === 'drill' && <ReceiveScreen onOpen={openShared} onDecline={() => navigate('practice')} />}
        </Suspense>
      </main>
      <footer className="site-footer">
        <p>{t('footer.text')}</p>
      </footer>
    </>
  );
}

function Header() {
  const { t, settings, update } = useSettings();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  return (
    <header className="site-header">
      <div className="header-inner">
        <div className="brand">
          <p className="brand-name">
            <svg className="logo" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
              <circle cx="14" cy="14" r="9" fill="none" stroke="currentColor" strokeWidth="3" />
              <path d="M21 21l7 7" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
              <path d="M10 14.5l3 3 5.5-6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {t('app.name')}
          </p>
          <p className="tagline">{t('app.tagline')}</p>
        </div>
        <div className="header-tools">
          <div className="lang-switch" role="group" aria-label={t('lang.label')}>
            {LANGS.map((l) => (
              <button
                key={l}
                type="button"
                lang={l}
                className="btn btn-toggle"
                aria-pressed={settings.lang === l}
                onClick={() => update({ lang: l })}
              >
                {LANG_NAMES[l].short}
                {LANG_NAMES[l].short !== LANG_NAMES[l].label && <span className="sr-only"> ({LANG_NAMES[l].label})</span>}
              </button>
            ))}
          </div>
          <button ref={buttonRef} type="button" className="btn btn-secondary settings-button" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((o) => !o)}>
            <span aria-hidden="true" className="icon">
              ⚙
            </span>{' '}
            {t('settings.button')}
          </button>
        </div>
      </div>
      <p className="privacy-badge">
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M12 2l8 3v6c0 5-3.4 9.4-8 11-4.6-1.6-8-6-8-11V5l8-3z" fill="currentColor" />
          <path d="M8 12l3 3 5-6" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {t('privacy.badge')}
      </p>
      <div
        id={panelId}
        className="settings-panel"
        hidden={!open}
        role="region"
        aria-label={t('settings.title')}
        onKeyDown={(e) => {
          if (e.key === 'Escape') close();
        }}
      >
        <h2 className="settings-title">{t('settings.title')}</h2>
        <fieldset>
          <legend>{t('settings.textSize')}</legend>
          <div className="segmented">
            {TEXT_SIZES.map((size) => (
              <label key={size} className={`seg seg-${size}`}>
                <input type="radio" name="text-size" value={size} checked={settings.textSize === size} onChange={() => update({ textSize: size })} />
                <span>{t(`settings.size.${size}`)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="check-row">
          <input type="checkbox" checked={settings.highContrast} onChange={(e) => update({ highContrast: e.target.checked })} />
          <span>{t('settings.contrast')}</span>
        </label>
        <p className="muted">{t('settings.motion')}</p>
        <button type="button" className="btn btn-secondary" onClick={close}>
          {t('settings.close')}
        </button>
      </div>
    </header>
  );
}
