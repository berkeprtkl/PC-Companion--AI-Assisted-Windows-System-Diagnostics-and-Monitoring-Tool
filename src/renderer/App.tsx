import { useEffect, useMemo, useState } from 'react';
import type { Lang, Theme } from '../shared/types';
import { I18nContext, translate, type TKey } from './i18n';
import Overview from './pages/Overview';
import Events from './pages/Events';
import Assistant from './pages/Assistant';
import Settings from './pages/Settings';

type Page = 'overview' | 'events' | 'assistant' | 'files' | 'photos' | 'settings';

const NAV: { id: Page; label: TKey; soon?: boolean }[] = [
  { id: 'overview', label: 'nav.overview' },
  { id: 'events', label: 'nav.events' },
  { id: 'assistant', label: 'nav.assistant' },
  { id: 'files', label: 'nav.files', soon: true },
  { id: 'photos', label: 'nav.photos', soon: true },
];

export default function App() {
  const [lang, setLang] = useState<Lang>('tr');
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem('theme') as Theme | null;
    return saved === 'light' ? 'light' : 'dark';
  });
  const [page, setPage] = useState<Page>('overview');
  const [assistEvent, setAssistEvent] = useState<number | null>(null);

  useEffect(() => {
    void window.companion.getSettings().then((s) => {
      setLang(s.lang);
      const savedTheme = (localStorage.getItem('theme') as Theme | null) || s.theme;
      if (savedTheme) {
        setTheme(savedTheme);
      }
    });
  }, []);

  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.body.className = `theme-${theme}`;
    localStorage.setItem('theme', theme);
  }, [theme]);

  const i18n = useMemo(() => ({
    lang, locale: lang === 'tr' ? 'tr-TR' : 'en-US',
    t: (key: TKey, params?: Record<string, string | number>) => translate(lang, key, params),
  }), [lang]);
  const t = i18n.t;

  const analyze = (id: number) => { setAssistEvent(id); setPage('assistant'); };

  return (
    <I18nContext.Provider value={i18n}>
      <div className="app">
        <nav className="sidebar" aria-label="Main">
          <div className="brand"><div className="brand-dot">PC</div>{t('app.name')}</div>
          {NAV.map((n) => (
            <button key={n.id} className={`nav-item ${page === n.id ? 'active' : ''} ${n.soon ? 'disabled' : ''}`} onClick={() => setPage(n.id)}>
              <span>{t(n.label)}</span>
              {n.soon && <span className="pill">{t('nav.soon')}</span>}
            </button>
          ))}
          <div className="nav-spacer" />
          <button className={`nav-item ${page === 'settings' ? 'active' : ''}`} onClick={() => setPage('settings')}>{t('nav.settings')}</button>
        </nav>
        <main className="main">
          {page === 'overview' && <Overview />}
          {page === 'events' && <Events onAnalyze={analyze} />}
          {page === 'assistant' && <Assistant key={assistEvent ?? 'none'} initialEventId={assistEvent} />}
          {(page === 'files' || page === 'photos') && (
            <div className="soon"><div className="box"><h1>{t(page === 'files' ? 'nav.files' : 'nav.photos')}</h1><span className="pill">{t('nav.soon')}</span><p>{t('soon.body')}</p></div></div>
          )}
          {page === 'settings' && <Settings onLang={setLang} onTheme={setTheme} />}
        </main>
      </div>
    </I18nContext.Provider>
  );
}
