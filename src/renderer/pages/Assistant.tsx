import { useCallback, useEffect, useRef, useState } from 'react';
import type { AiConfigStatus, AppSettings, ChatMessage, Lang, PcEvent, TroubleshootStep } from '../../shared/types';
import { useI18n, type TKey } from '../i18n';
import { FormattedText } from '../components/FormattedText';

interface UiMessage extends ChatMessage { error?: boolean }
// Chat history is kept in memory for the session (per selected event); steps are persisted in SQLite.
const chatStore = new Map<string, UiMessage[]>();
const keyOf = (id: number | null) => (id === null ? 'free' : `e${id}`);

// Extract bulleted/numbered solution steps from assistant text
function extractStepsFromAssistantMessage(text: string): string[] {
  const steps: string[] = [];
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    // Exclude major section headers like "5. Adım Adım Çözüm:", "6. Adım Adım Çözüm", "1. Ne oldu?", etc.
    if (/^\d+[\).]?\s*(?:Ad[ıi]m\s*Ad[ıi]m|Step[- ]by|Ne\s*oldu|Neleri|Olas[ıi]|Belirsiz|[ÖO]neri|Beklenen|Sonraki|Ne\s*zaman|Teknik|G[üu]venlik)/i.test(trimmed)) {
      continue;
    }
    // Must be an actual actionable step line:
    // e.g. "• Adım 1: ...", "• Adım 5 (Sonuç Değerlendirme): ...", "• Step 1: ..."
    const stepMatch = /^(?:[•* -]\s*)?(?:Ad[ıi]m\s*\d+|Step\s*\d+)\s*(?:\([^)]+\))?\s*[:.-]\s*(.+)$/i.exec(trimmed);
    if (stepMatch && stepMatch[1].length > 4) {
      steps.push(trimmed.replace(/^[•* -]\s*/, ''));
    }
  }
  return steps;
}

function getAlternativeStepsForContext(lastUserMsg: string, lang: Lang): string[] {
  const lower = (lastUserMsg || '').toLowerCase();
  if (lang === 'tr') {
    if (/ram|bellek|slot|ddr/i.test(lower)) {
      return [
        'Adım 1 (CMOS Sıfırlama): Güç kablosunu çekip anakart üzerindeki yuvarlak BIOS (CMOS) pilini 3 dakika çıkarıp takarak bellek profillerini ve donanım tablosunu sıfırlayın.',
        'Adım 2 (Tekli İzolasyon): Yeni RAM modülünü tek başına yalnızca 2. yuvaya (A2) takıp diğer tüm RAM modüllerini çıkarın.',
        'Adım 3 (XMP Devre Dışı): BIOS ayarlarına girip XMP / DOCP profilini kapatın (Standart JEDEC 2133/2400MHz temel frekansında çalıştırın).',
        'Adım 4 (Yuva Değişimi): Yeni RAM modülünü 4. yuvaya (B2) takarak anakart yuvasında arıza olup olmadığını test edin.',
        'Adım 5 (Sonuç Değerlendirme): Bilgisayarı açıp Görev Yöneticisi Performans > Bellek sekmesinde kapasiteyi kontrol edin.'
      ];
    }
    if (/çök|hata|crash|opera|oyun|exe/i.test(lower)) {
      return [
        'Adım 1 (Bileşen Deposu Onarımı): Komut İstemi\'ni Yönetici olarak açıp "DISM /Online /Cleanup-Image /RestoreHealth" komutuyla Windows bileşenlerini onarın.',
        'Adım 2 (Temiz Grafik Sürücüsü Kurulumu): Ekran kartı sürücüsünü (NVIDIA/AMD/Intel) üretici yükleyicisinde "Temiz Kurulum" kutucuğunu işaretleyerek yeniden kurun.',
        'Adım 3 (C++ ve DirectX Paketleri): Microsoft Visual C++ 2015-2022 Yeniden Dağıtılabilir ve DirectX Runtime paketlerini onarın veya baştan kurun.',
        'Adım 4 (Kullanıcı Profili Sıfırlama): Uygulamanın AppData klasöründeki kullanıcı önbelleğini temizleyip varsayılan ayarlara dönmesini sağlayın.',
        'Adım 5 (Sonuç Değerlendirme): Uygulamayı başlatıp çökmenin tekrarlayıp tekrarlamadığını test edin.'
      ];
    }
    return [
      'Adım 1 (Temiz Başlatma): msconfig aracılığıyla tüm Microsoft dışı hizmetleri ve başlangıç programlarını kapatarak Temiz Önyükleme modunda başlatın.',
      'Adım 2 (Disk Sektör Denetimi): Komut İstemi\'nden "chkdsk C: /f /r" komutu ile dosya sistemi bozulmalarını ve sektörleri taratın.',
      'Adım 3 (Hızlı Başlatmayı Kapatma): Denetim Masası Güç Seçenekleri\'nden "Hızlı Başlatma (Fast Startup)" özelliğini devre dışı bırakın.',
      'Adım 4 (Sistem Geri Yükleme): Sorun başlamadan önceki en son kararlı Sistem Geri Yükleme noktasına dönmeyi deneyin.',
      'Adım 5 (Sonuç Değerlendirme): Sistemi normal modda yeniden başlatıp donmanın devam edip etmediğini gözlemleyin.'
    ];
  } else {
    return [
      'Step 1 (CMOS Reset): Unplug the power cable and remove the coin-cell battery on the motherboard for 3 minutes to reset memory timings.',
      'Step 2 (Single Stick Test): Install only the new stick into slot A2 with all other sticks removed.',
      'Step 3 (Disable XMP): Enter BIOS setup and ensure XMP/DOCP is set to Disabled.',
      'Step 4 (Slot Swap): Move stick to slot B2 to test motherboard slot integrity.',
      'Step 5 (Final Evaluation): Boot Windows and inspect Task Manager > Performance > Memory.'
    ];
  }
}

export default function Assistant({ initialEventId }: { initialEventId: number | null }) {
  const { t, lang, locale } = useI18n();
  const [events, setEvents] = useState<PcEvent[]>([]);
  const [eventId, setEventId] = useState<number | null>(initialEventId);
  const [messages, setMessages] = useState<UiMessage[]>(chatStore.get(keyOf(initialEventId)) ?? []);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [ai, setAi] = useState<AiConfigStatus | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [pending, setPending] = useState<string | null>(null); // message waiting for consent
  const [steps, setSteps] = useState<TroubleshootStep[]>([]);
  const [newStep, setNewStep] = useState('');
  const [stepNotes, setStepNotes] = useState<Record<number, string>>({});
  const [guidedQueue, setGuidedQueue] = useState<string[]>([]);
  const [dismissedPrompts, setDismissedPrompts] = useState<Set<number>>(new Set());
  const [isResolved, setIsResolved] = useState<boolean>(false);
  const [showAlternativeOffer, setShowAlternativeOffer] = useState<boolean>(false);

  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void window.companion.listEvents({ limit: 100 }).then(setEvents);
    void window.companion.getSettings().then(setSettings);
    void window.companion.getAiStatus().then(setAi);
  }, []);

  useEffect(() => {
    let active = true;
    setHistoryLoading(true);
    setMessages(chatStore.get(keyOf(eventId)) ?? []);
    void window.companion.listChatMessages(eventId).then((history) => {
      if (!active) return;
      const restored = history as UiMessage[];
      chatStore.set(keyOf(eventId), restored);
      setMessages(restored);
      setHistoryLoading(false);
    }).catch(() => { if (active) setHistoryLoading(false); });
    return () => { active = false; };
  }, [eventId]);

  useEffect(() => {
    void window.companion.listSteps(eventId).then(setSteps);
    setGuidedQueue([]);
    setIsResolved(false);
    setShowAlternativeOffer(false);
  }, [eventId]);

  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [messages, busy]);
  useEffect(() => {
    if (!showPreview && pending === null) return;
    void window.companion.previewAiContext(eventId, lang).then(setPreview);
  }, [showPreview, pending, eventId, lang]);

  const commit = useCallback((id: number | null, next: UiMessage[]) => { chatStore.set(keyOf(id), next); setMessages(next); }, []);

  const deliver = useCallback(async (text: string) => {
    const history = [...(chatStore.get(keyOf(eventId)) ?? []), { role: 'user' as const, content: text }];
    commit(eventId, history);
    try { await window.companion.addChatMessage(eventId, { role: 'user', content: text }); } catch { /* keep session usable */ }
    setBusy(true);
    try {
      const res = await window.companion.aiChat({
        messages: history.filter((m) => !m.error).map(({ role, content }) => ({ role, content })),
        eventId, lang,
      });
      if (res.ok && res.text) {
        const reply: UiMessage = { role: 'assistant', content: res.text, demo: res.demo, source: res.source };
        commit(eventId, [...history, reply]);
        try { await window.companion.addChatMessage(eventId, reply); } catch { /* keep session usable */ }
      }
      else {
        const key = `ai.err.${res.error ?? 'invalid'}` as TKey;
        commit(eventId, [...history, { role: 'assistant', content: t(key, { detail: res.detail ?? '' }), error: true }]);
      }
    } finally { setBusy(false); }
  }, [eventId, lang, commit, t]);

  const send = useCallback(async (text: string) => {
    const clean = text.trim();
    if (!clean || busy || historyLoading) return;
    const s = settings ?? (await window.companion.getSettings());
    if (s.aiMode === 'live' && ai?.configured && !s.aiConsentGiven) { setPending(clean); return; }
    setInput('');
    await deliver(clean);
  }, [busy, settings, ai, deliver]);

  const allowConsent = async () => {
    const text = pending; if (!text) return;
    setSettings(await window.companion.setSettings({ aiConsentGiven: true }));
    setPending(null); setInput('');
    await deliver(text);
  };

  const addStep = async (title: string) => {
    const clean = title.trim(); if (!clean) return;
    await window.companion.addStep(eventId, clean);
    setNewStep('');
    setSteps(await window.companion.listSteps(eventId));
  };

  // Start guided flow: clear old steps, initialize queue, add step 1
  const startGuidedFlow = async (extracted: string[]) => {
    if (!extracted.length) return;
    setIsResolved(false);
    setShowAlternativeOffer(false);
    await window.companion.clearSteps(eventId);

    const [first, ...rest] = extracted;
    setGuidedQueue(rest);
    await addStep(first);
  };

  // Intermediate step "Uyguladım, İlerle ➡️"
  const proceedToNextStep = async (st: TroubleshootStep) => {
    const note = stepNotes[st.id] ?? st.note;
    await window.companion.updateStep(st.id, 'worked', note);

    if (guidedQueue.length > 0) {
      const [nextStep, ...remaining] = guidedQueue;
      setGuidedQueue(remaining);
      await addStep(nextStep);
    } else {
      const updated = await window.companion.listSteps(eventId);
      setSteps(updated);
    }
  };

  // Final evaluation step (Step 5): [🟢 Oldu] [🟡 Değişmedi] [🔴 Olmadı]
  const stepResult = async (st: TroubleshootStep, result: TroubleshootStep['result']) => {
    const note = stepNotes[st.id] ?? st.note;
    await window.companion.updateStep(st.id, result, note);
    const updated = await window.companion.listSteps(eventId);
    setSteps(updated);

    const label = result === 'worked' ? t('ai.steps.worked') : result === 'worse' ? t('ai.steps.worse') : t('ai.steps.nochange');
    await send(t('ai.steps.report', { title: st.title, result: label }));

    if (result === 'worked') {
      setIsResolved(true);
      setShowAlternativeOffer(false);
      setGuidedQueue([]);
    } else {
      // If result is 'worse' (Olmadı) or 'no-change' (Değişmedi), show Alternative Offer (Plan B)!
      setShowAlternativeOffer(true);
    }
  };

  const startAlternativePlan = async () => {
    const lastUser = [...messages].reverse().find(m => m.role === 'user')?.content || '';
    const altSteps = getAlternativeStepsForContext(lastUser, lang);
    await startGuidedFlow(altSteps);
  };

  const resetAllSteps = async () => {
    await window.companion.clearSteps(eventId);
    setSteps([]);
    setGuidedQueue([]);
    setIsResolved(false);
    setShowAlternativeOffer(false);
  };

  const resultLabel = (r: TroubleshootStep['result']) =>
    r === 'worked' ? t('ai.steps.worked') : r === 'worse' ? t('ai.steps.worse') : r === 'no-change' ? t('ai.steps.nochange') : t('ai.steps.pending');
  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant' && !m.error);

  // Chronological order 1..5 for steps
  const orderedSteps = [...steps].sort((a, b) => a.id - b.id);

  return (
    <>
      <div className="page-head"><h1>{t('ai.title')}</h1><span className="muted small">{t('ai.safety')}</span></div>
      {ai && !ai.configured && settings?.aiMode === 'live' && (
        <div className="banner warning" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <span>{t('ai.err.no-key')}</span>
          <button className="btn small" onClick={async () => {
            const next = await window.companion.setSettings({ aiMode: 'demo' });
            setSettings(next);
          }}>{t('set.ai.switchToDemo')}</button>
        </div>
      )}
      {settings?.aiMode === 'demo' && <div className="banner warning"><span className="badge demo">{t('common.demo')}</span> {t('set.ai.demo')}</div>}

      <div className="chat-layout">
        <section className="card chat">
          <div className="chat-top">
            <label className="muted small" htmlFor="ev-select">{t('ai.event')}</label>
            <select id="ev-select" className="select" value={eventId ?? ''} onChange={(e) => setEventId(e.target.value === '' ? null : Number(e.target.value))} style={{ maxWidth: 380 }}>
              <option value="">{t('ai.noEvent')}</option>
              {eventId !== null && !events.some((e) => e.id === eventId) && <option value={eventId}>#{eventId}</option>}
              {events.map((e) => (
                <option key={e.id} value={e.id}>{new Date(e.ts).toLocaleString(locale)} • {e.processName ?? e.provider} • {t(`ev.kind.${e.kind}` as const)}</option>
              ))}
            </select>
            <button className="btn small" onClick={() => setShowPreview((v) => !v)}>{showPreview ? t('ai.previewHide') : t('ai.preview')}</button>
          </div>
          {showPreview && (
            <div style={{ padding: '0 16px' }}>
              <h2 style={{ marginTop: 12 }}>{t('ai.previewTitle')}</h2>
              <pre className="raw">{preview ?? t('common.loading')}</pre>
            </div>
          )}
          <div className="chat-log" ref={logRef}>
            {messages.map((m, i) => (
              <div key={i} className={`msg ${m.error ? 'error' : m.role}`}>
                {m.role === 'assistant' && (
                  <div style={{ marginBottom: 6, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {m.source === 'RULE_ENGINE' ? (
                      <span className="badge ok" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <span>⚙️</span> {t('ai.source.rule')}
                      </span>
                    ) : m.source === 'AI_ASSISTED' ? (
                      <span className="badge warning" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <span>🤖</span> {t('ai.source.ai')}
                      </span>
                    ) : (m.demo || m.source === 'DEMO') ? (
                      <span className="badge demo">{t('ai.demoBadge')}</span>
                    ) : null}
                  </div>
                )}
                <FormattedText content={m.content} />
              </div>
            ))}
            {busy && <div className="msg assistant muted">{t('ai.thinking')}</div>}
          </div>
          <form className="chat-input" onSubmit={(e) => { e.preventDefault(); void send(input); }}>
            <textarea value={input} placeholder={t('ai.placeholder')} onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(input); } }} aria-label={t('ai.placeholder')} />
            <button className="btn primary" type="submit" disabled={busy || historyLoading || !input.trim()}>{t('common.send')}</button>
          </form>
        </section>

        <div className="side-col">
          <section className="card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
              <h2 style={{ margin: 0 }}>{t('ai.steps')}</h2>
              {steps.length > 0 && (
                <button className="btn small" style={{ fontSize: 11, padding: '2px 8px' }} onClick={() => void resetAllSteps()}>
                  ↺ {t('ai.steps.resetBtn')}
                </button>
              )}
            </div>
            <p className="muted small" style={{ marginTop: 0 }}>{t('ai.steps.note')}</p>

            {/* Step-by-step recommendation prompt */}
            {(() => {
              const lastMsgIndex = messages.length - 1;
              if (lastAssistant && !dismissedPrompts.has(lastMsgIndex) && steps.every(s => s.result !== 'pending') && !isResolved && !showAlternativeOffer) {
                const candidates = extractStepsFromAssistantMessage(lastAssistant.content);
                if (candidates.length > 0) {
                  return (
                    <div className="step-prompt">
                      <div className="step-prompt-title">
                        <span>💡</span>
                        <span>{t('ai.steps.promptTitle')}</span>
                      </div>
                      <p>{t('ai.steps.promptQuestion')}</p>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button className="btn small primary" onClick={() => void startGuidedFlow(candidates)}>
                          {t('ai.steps.startBtn')}
                        </button>
                        <button className="btn small" onClick={() => setDismissedPrompts(prev => new Set(prev).add(lastMsgIndex))}>
                          {t('ai.steps.dismissBtn')}
                        </button>
                      </div>
                    </div>
                  );
                }
              }
              return null;
            })()}

            {steps.length === 0 && <div className="muted small">{t('ai.steps.empty')}</div>}

            {orderedSteps.map((st, idx) => {
              const isCurrentActive = st.result === 'pending';
              const stepClass = `step ${st.result} ${isCurrentActive ? 'active' : ''}`;
              return (
                <div className={stepClass} key={st.id}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      {st.title.match(/^(?:Ad[ıi]m\s*\d+|Step\s*\d+)/i)?.[0] || `ADIM ${idx + 1}`}
                    </span>
                    <span className="muted small">{new Date(st.ts).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                  <div className="step-title">{st.title.replace(/^(?:Ad[ıi]m\s*\d+|Step\s*\d+)\s*(?:\([^)]+\))?\s*[:.-]\s*/i, (m) => m.includes('(') ? m.slice(m.indexOf('(')) : '')}</div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
                    <span className={`step-status-tag ${st.result}`}>
                      {st.result === 'worked' && '🟢 '}
                      {st.result === 'no-change' && '🟡 '}
                      {st.result === 'worse' && '🔴 '}
                      {st.result === 'pending' && '🔵 '}
                      {st.result === 'worked' ? (isResolved ? t('ai.steps.worked') : 'Uygulandı') : resultLabel(st.result)}
                    </span>
                  </div>

                  {st.note && <div className="muted small" style={{ marginTop: 4, fontStyle: 'italic' }}>Not: {st.note}</div>}

                  {st.result === 'worse' && (
                    <div className="muted small" style={{ color: 'var(--err)', marginTop: 6 }}>
                      {t('ai.steps.worseWarning')}
                    </div>
                  )}

                  {isCurrentActive && (
                    <div style={{ marginTop: 10 }}>
                      <input className="input" style={{ width: '100%', marginBottom: 8, fontSize: 12, padding: '5px 8px' }}
                        aria-label={t('ai.steps.notePlaceholder')} placeholder={t('ai.steps.notePlaceholder')}
                        value={stepNotes[st.id] ?? st.note} onChange={(e) => setStepNotes((prev) => ({ ...prev, [st.id]: e.target.value }))} />

                      {guidedQueue.length > 0 ? (
                        /* Intermediate Step: show ONLY "Uyguladım, İlerle ➡️" button */
                        <div className="step-actions">
                          <button className="btn small next-step" disabled={busy} onClick={() => void proceedToNextStep(st)}>
                            {t('ai.steps.appliedAndNext')}
                          </button>
                        </div>
                      ) : (
                        /* Final Evaluation Step (Step 5): show the 3 evaluation buttons */
                        <div>
                          <div className="muted small" style={{ fontWeight: 600, color: 'var(--accent)', marginBottom: 6 }}>
                            📊 {t('ai.steps.evalTitle')}:
                          </div>
                          <div className="step-actions">
                            <button className="btn small worked" disabled={busy} onClick={() => void stepResult(st, 'worked')}>
                              {t('ai.steps.workedBtn')}
                            </button>
                            <button className="btn small no-change" disabled={busy} onClick={() => void stepResult(st, 'no-change')}>
                              {t('ai.steps.nochangeBtn')}
                            </button>
                            <button className="btn small worse" disabled={busy} onClick={() => void stepResult(st, 'worse')}>
                              {t('ai.steps.failedBtn')}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {isResolved && (
              <div className="step-alert success">
                {t('ai.steps.successMsg')}
              </div>
            )}

            {showAlternativeOffer && !isResolved && (
              <div className="step-prompt alt" style={{ marginTop: 10 }}>
                <div className="step-prompt-title">
                  <span>💡</span>
                  <span>{t('ai.steps.altTitle')}</span>
                </div>
                <p>{t('ai.steps.altQuestion')}</p>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn small primary" onClick={() => void startAlternativePlan()}>
                    {t('ai.steps.startAltBtn')}
                  </button>
                  <button className="btn small" onClick={() => setShowAlternativeOffer(false)}>
                    {t('ai.steps.dismissBtn')}
                  </button>
                </div>
              </div>
            )}

            {!isResolved && !showAlternativeOffer && guidedQueue.length === 0 && steps.length > 0 && steps.every(s => s.result !== 'pending') && (
              <div className="step-alert warning">
                {t('ai.steps.allTriedMsg')}
              </div>
            )}

            <div className="sep" />
            <div style={{ display: 'flex', gap: 6 }}>
              <input className="input" style={{ minWidth: 0, flex: 1 }} placeholder={t('ai.steps.add')} value={newStep}
                onChange={(e) => setNewStep(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void addStep(newStep); }} />
              <button className="btn small" onClick={() => void addStep(newStep)} disabled={!newStep.trim()}>+</button>
            </div>
          </section>
        </div>
      </div>

      {pending !== null && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal">
            <h1 style={{ fontSize: 18 }}>{t('ai.consent.title')}</h1>
            <p>{t('ai.consent.body', { provider: ai?.provider ?? '', url: ai?.baseUrl ?? '' })}</p>
            <pre className="raw">{preview ?? t('common.loading')}</pre>
            <div className="actions" style={{ justifyContent: 'flex-end' }}>
              <button className="btn" onClick={() => setPending(null)}>{t('common.cancel')}</button>
              <button className="btn primary" onClick={() => void allowConsent()}>{t('ai.consent.allow')}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
