import { useEffect, useState } from 'react';
import type { AiConfigStatus, AppSettings, Lang, Theme } from '../../shared/types';
import { useI18n } from '../i18n';

export default function Settings({ onLang, onTheme }: { onLang: (l: Lang) => void; onTheme?: (t: Theme) => void }) {
  const { t } = useI18n();
  const [s, setS] = useState<AppSettings | null>(null);
  const [ai, setAi] = useState<AiConfigStatus | null>(null);
  const [msg, setMsg] = useState('');
  const [showBottleneckModal, setShowBottleneckModal] = useState(false);

  // Initialize theme from localStorage or document attribute or default dark
  const [currentTheme, setCurrentTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem('theme') as Theme | null;
    if (saved === 'dark' || saved === 'light') return saved;
    const docTheme = document.documentElement.getAttribute('data-theme') as Theme | null;
    if (docTheme === 'dark' || docTheme === 'light') return docTheme;
    return 'dark';
  });

  useEffect(() => {
    void window.companion.getSettings().then((settings) => {
      setS(settings);
      if (settings?.theme) {
        setCurrentTheme(settings.theme);
        localStorage.setItem('theme', settings.theme);
      }
    });
    void window.companion.getAiStatus().then(setAi);
  }, []);

  if (!s) return <div className="muted">{t('common.loading')}</div>;

  const patch = async (p: Partial<AppSettings>) => {
    try {
      const updated = await window.companion.setSettings(p);
      setS(updated);
      return updated;
    } catch {
      setS((prev) => (prev ? { ...prev, ...p } : prev));
      return s;
    }
  };

  const handleThemeChange = async (theme: Theme) => {
    setCurrentTheme(theme);
    localStorage.setItem('theme', theme);
    document.documentElement.setAttribute('data-theme', theme);
    document.body.className = `theme-${theme}`;
    onTheme?.(theme);
    setS((prev) => (prev ? { ...prev, theme } : prev));

    try {
      const updated = await window.companion.setSettings({ theme });
      if (updated && updated.theme) {
        setS(updated);
      }
    } catch {
      /* ignore if main process schema is still syncing */
    }
  };

  const clear = async () => {
    if (!window.confirm(t('set.data.clearConfirm'))) return;
    await window.companion.clearAppData();
    setS(await window.companion.getSettings());
    onLang('tr');
    void handleThemeChange('dark');
    setMsg(t('set.data.cleared'));
  };

  return (
    <>
      <div className="page-head"><h1>{t('set.title')}</h1></div>

      <div className="settings-layout">
        {/* Sol Kolon */}
        <div className="settings-column">
          {/* Dil Ayari */}
          <section className="card">
            <h2>{t('set.language')}</h2>
            <div className="form-row" style={{ marginBottom: 0 }}>
              <select className="select" style={{ width: '100%' }} value={s.lang} aria-label={t('set.language')}
                onChange={(e) => { const l = e.target.value as Lang; void patch({ lang: l }); onLang(l); }}>
                <option value="tr">Türkçe</option>
                <option value="en">English</option>
              </select>
              <div className="muted small" style={{ marginTop: 6 }}>{t('set.language.hint')}</div>
            </div>
          </section>

          {/* Görünüm ve Tema Ayari */}
          <section className="card">
            <h2>{t('set.theme')}</h2>
            <div className="muted small" style={{ marginBottom: 12 }}>{t('set.theme.hint')}</div>
            <div className="theme-toggle-grid">
              <button
                type="button"
                className={`theme-card ${currentTheme === 'dark' ? 'active' : ''}`}
                onClick={() => void handleThemeChange('dark')}
              >
                <div className="theme-card-preview dark-preview">
                  <div className="preview-top-bar" />
                  <div className="preview-body">
                    <div className="preview-sidebar" />
                    <div className="preview-content">
                      <div className="preview-block" />
                      <div className="preview-block small" />
                    </div>
                  </div>
                </div>
                <div className="theme-card-info">
                  <div className="theme-card-title">
                    <span>🌙 {t('set.theme.dark')}</span>
                    {currentTheme === 'dark' && <span className="theme-check">✓</span>}
                  </div>
                  <div className="muted small">{t('set.theme.darkDesc')}</div>
                </div>
              </button>

              <button
                type="button"
                className={`theme-card ${currentTheme === 'light' ? 'active' : ''}`}
                onClick={() => void handleThemeChange('light')}
              >
                <div className="theme-card-preview light-preview">
                  <div className="preview-top-bar" />
                  <div className="preview-body">
                    <div className="preview-sidebar" />
                    <div className="preview-content">
                      <div className="preview-block" />
                      <div className="preview-block small" />
                    </div>
                  </div>
                </div>
                <div className="theme-card-info">
                  <div className="theme-card-title">
                    <span>☀️ {t('set.theme.light')}</span>
                    {currentTheme === 'light' && <span className="theme-check">✓</span>}
                  </div>
                  <div className="muted small">{t('set.theme.lightDesc')}</div>
                </div>
              </button>
            </div>
          </section>

          {/* Darboğaz Testi (Tahmini Analiz) */}
          <section className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <h2 style={{ margin: 0 }}>{t('set.bottleneck.title')}</h2>
              <span className="badge info">{t('set.bottleneck.badge')}</span>
            </div>
            <p className="muted small" style={{ margin: '0 0 14px', lineHeight: 1.5 }}>
              {t('set.bottleneck.desc')}
            </p>
            <div className="bottleneck-action-box">
              <button
                type="button"
                className="btn primary"
                style={{ width: '100%', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 8, padding: '10px 16px', fontWeight: 600 }}
                onClick={() => setShowBottleneckModal(true)}
              >
                <span>⚡ {t('set.bottleneck.btn')}</span>
              </button>
              <div className="muted small" style={{ marginTop: 8, textAlign: 'center', fontSize: 11 }}>
                {t('set.bottleneck.note')}
              </div>
            </div>
          </section>

          {/* Veri ve Sıfırlama */}
          <section className="card">
            <h2>{t('set.data')}</h2>
            <p style={{ marginTop: 0 }}>{t('set.data.body')}</p>
            <div className="actions">
              <button className="btn" onClick={() => void window.companion.openExternalDoc('data-folder')}>{t('set.data.open')}</button>
              <button className="btn danger" onClick={() => void clear()}>{t('set.data.clear')}</button>
            </div>
            {msg && <div className="badge ok" style={{ marginTop: 8 }}>{msg}</div>}
          </section>
        </div>

        {/* Sağ Kolon */}
        <div className="settings-column">
          {/* Yapay Zekâ */}
          <section className="card">
            <h2>{t('set.ai')}</h2>
            <div className="form-row">
              <div className="muted small">{t('set.ai.mode')}</div>
              <label className="radio"><input type="radio" name="aimode" checked={s.aiMode === 'live'} onChange={() => void patch({ aiMode: 'live' })} /> {t('set.ai.live')}</label>
              <label className="radio"><input type="radio" name="aimode" checked={s.aiMode === 'demo'} onChange={() => void patch({ aiMode: 'demo' })} /> {t('set.ai.demo')}</label>
            </div>
            <div className="form-row">
              <div className="muted small">{t('set.ai.status')}</div>
              {ai && (
                <>
                  <span className={`badge ${ai.configured ? 'ok' : 'warning'}`}>{ai.configured ? t('set.ai.configured') : t('set.ai.notConfigured')}</span>
                  <dl className="kv" style={{ marginTop: 8 }}>
                    <dt>Provider</dt><dd>{ai.provider}</dd><dt>Model</dt><dd>{ai.model}</dd><dt>URL</dt><dd>{ai.baseUrl}</dd><dt>.env</dt><dd>{ai.envPath}</dd>
                  </dl>
                </>
              )}
              <p className="muted small">{t('set.ai.help')}</p>
              <button className="btn" onClick={() => void window.companion.openExternalDoc('env-example')}>{t('set.ai.openEnv')}</button>
            </div>
            <div className="form-row">
              <div className="muted small">{t('set.ai.consent')}</div>
              <div>{s.aiConsentGiven ? t('set.ai.consentGiven') : t('set.ai.consentNone')}</div>
              {s.aiConsentGiven && <button className="btn small" style={{ marginTop: 6 }} onClick={() => void patch({ aiConsentGiven: false })}>{t('set.ai.revoke')}</button>}
            </div>
          </section>

          {/* Hakkında */}
          <section className="card">
            <h2>{t('set.about')}</h2>
            <p style={{ margin: 0 }}>{t('set.about.body')}</p>
          </section>
        </div>
      </div>

      {/* Darboğaz Testi Modal */}
      {showBottleneckModal && (
        <div className="modal-backdrop" onClick={() => setShowBottleneckModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h2 style={{ margin: 0, color: 'var(--text)', fontSize: 16 }}>{t('set.bottleneck.modalTitle')}</h2>
              <span className="badge info">{t('set.bottleneck.badge')}</span>
            </div>
            <p style={{ lineHeight: 1.6, color: 'var(--muted)', margin: '0 0 18px' }}>
              {t('set.bottleneck.modalBody')}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button className="btn primary" onClick={() => setShowBottleneckModal(false)}>
                {t('set.bottleneck.close')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
