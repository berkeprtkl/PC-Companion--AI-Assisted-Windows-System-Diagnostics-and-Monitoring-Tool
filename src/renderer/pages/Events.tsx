import { useCallback, useEffect, useState } from 'react';
import type { EventFilter, EventKind, EventOrigin, EventSnapshot, PcEvent, Severity } from '../../shared/types';
import { useI18n } from '../i18n';
import { SeverityBadge, Sparkline } from '../components/widgets';

type Detail = { event: PcEvent; snapshot: EventSnapshot | null; related: PcEvent[] };

export default function Events({ onAnalyze }: { onAnalyze: (id: number) => void }) {
  const { t, locale } = useI18n();
  const [search, setSearch] = useState('');
  const [origin, setOrigin] = useState<EventOrigin | 'all'>('all');
  const [kind, setKind] = useState<EventKind | 'all'>('all');
  const [level, setLevel] = useState<Severity | 'all'>('all');
  const [unrev, setUnrev] = useState(false);
  const [events, setEvents] = useState<PcEvent[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [scanning, setScanning] = useState(false);

  const load = useCallback(async () => {
    const f: EventFilter = { search, origin, kind, level, onlyUnreviewed: unrev };
    setEvents(await window.companion.listEvents(f));
  }, [search, origin, kind, level, unrev]);

  useEffect(() => { const h = setTimeout(() => void load(), 200); return () => clearTimeout(h); }, [load]);
  useEffect(() => window.companion.onEventsChanged(() => void load()), [load]);
  useEffect(() => {
    if (selected === null) { setDetail(null); return; }
    void window.companion.getEvent(selected).then(setDetail);
  }, [selected, events]);

  const scan = async () => { setScanning(true); try { await window.companion.scanNow(); await load(); } finally { setScanning(false); } };
  const toggleReviewed = async (e: PcEvent) => { await window.companion.markReviewed(e.id, !e.reviewed); await load(); };
  const fmt = (ts: number) => new Date(ts).toLocaleString(locale);

  const kinds: (EventKind | 'all')[] = ['all', 'app-crash', 'app-hang', 'app-error', 'wer', 'system-error', 'hardware', 'other'];
  const levels: (Severity | 'all')[] = ['all', 'critical', 'error', 'warning', 'info'];

  const stat = (pick: (s: EventSnapshot['samples'][number]) => { status: string; value: number | null }) =>
    (detail?.snapshot?.samples ?? []).map((s) => { const v = pick(s); return v.status === 'ok' ? v.value : null; });
  const range = (arr: (number | null)[], unit: string) => {
    const v = arr.filter((x): x is number => x !== null);
    return v.length ? `${Math.min(...v).toFixed(0)}–${Math.max(...v).toFixed(0)}${unit}` : t('ev.detail.noData');
  };

  return (
    <>
      <div className="page-head"><h1>{t('ev.title')}</h1></div>
      <div className="toolbar">
        <input className="input" placeholder={t('ev.search')} value={search} onChange={(e) => setSearch(e.target.value)} aria-label={t('ev.search')} />
        <select className="select" value={origin} onChange={(e) => setOrigin(e.target.value as EventOrigin | 'all')} aria-label={t('ev.origin')}>
          <option value="all">{t('ev.origin')}: {t('ev.origin.all')}</option>
          <option value="windows">{t('ev.origin.windows')}</option>
          <option value="app">{t('ev.origin.app')}</option>
        </select>
        <select className="select" value={kind} onChange={(e) => setKind(e.target.value as EventKind | 'all')} aria-label={t('ev.kind')}>
          {kinds.map((k) => <option key={k} value={k}>{t(`ev.kind.${k}` as const)}</option>)}
        </select>
        <select className="select" value={level} onChange={(e) => setLevel(e.target.value as Severity | 'all')} aria-label={t('ev.level')}>
          {levels.map((l) => <option key={l} value={l}>{t(`ev.level.${l}` as const)}</option>)}
        </select>
        <label className="check"><input type="checkbox" checked={unrev} onChange={(e) => setUnrev(e.target.checked)} /> {t('ev.unreviewed')}</label>
        <button className="btn" onClick={() => void scan()} disabled={scanning}>{scanning ? t('ev.scanning') : t('ev.scan')}</button>
      </div>

      <div className="events-layout">
        <div className="card table-wrap">
          {events.length === 0 ? <div className="empty">{t('ev.empty')}</div> : (
            <table>
              <thead><tr><th>{t('ev.col.time')}</th><th>{t('ev.col.source')}</th><th>{t('ev.col.type')}</th><th>{t('ev.col.severity')}</th><th>{t('ev.col.summary')}</th></tr></thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.id} className={`row ${selected === e.id ? 'selected' : ''} ${e.reviewed ? '' : 'unreviewed'}`} onClick={() => setSelected(e.id)}>
                    <td>{fmt(e.ts)}</td>
                    <td>{e.processName ?? e.provider}<div className="muted small">{e.origin === 'app' ? t('ev.origin.app') : e.provider}</div></td>
                    <td>{t(`ev.kind.${e.kind}` as const)}</td>
                    <td><SeverityBadge level={e.level} /></td>
                    <td className="summary" title={e.message}>{e.message.split('\n')[0]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <aside className="card detail">
          {!detail ? <div className="empty">{t('ev.select')}</div> : (
            <>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <SeverityBadge level={detail.event.level} />
                <b>{t(`ev.kind.${detail.event.kind}` as const)}</b>
                <span className="muted small">{fmt(detail.event.ts)}</span>
              </div>
              <dl className="kv" style={{ marginTop: 12 }}>
                <dt>{t('ev.detail.origin')}</dt><dd>{detail.event.origin === 'app' ? t('ev.origin.app') : t('ev.origin.windows')}</dd>
                <dt>{t('ev.detail.process')}</dt><dd>{detail.event.processName ?? t('common.unknown')}</dd>
                <dt>{t('ev.detail.channel')}</dt><dd>{detail.event.channel}</dd>
                <dt>{t('ev.detail.provider')}</dt><dd>{detail.event.provider}</dd>
                <dt>{t('ev.detail.eventId')}</dt><dd>{detail.event.eventId ?? '—'}</dd>
                <dt>{t('ev.detail.code')}</dt><dd>{detail.event.errorCode ?? '—'}</dd>
              </dl>

              <div className="actions">
                <button className="btn primary" onClick={() => onAnalyze(detail.event.id)}>{t('ev.detail.analyze')}</button>
                <button className="btn" onClick={() => void toggleReviewed(detail.event)}>
                  {detail.event.reviewed ? t('ev.detail.markUnreviewed') : t('ev.detail.markReviewed')}
                </button>
              </div>

              <div className="sep" />
              <h2>{t('ev.detail.original')}</h2>
              <pre className="raw">{detail.event.message || '—'}</pre>
              <div className="muted small">{t('ev.detail.originalNote')}</div>

              <div className="sep" />
              <h2>{t('ev.detail.metrics')}</h2>
              {detail.snapshot && detail.snapshot.samples.length ? (
                <>
                  <div className="muted small">CPU % · {range(stat((s) => s.cpuLoad), '%')}</div>
                  <Sparkline values={stat((s) => s.cpuLoad)} />
                  <div className="muted small" style={{ marginTop: 8 }}>RAM % · {range(stat((s) => s.ramUsedPct), '%')}</div>
                  <Sparkline values={stat((s) => s.ramUsedPct)} />
                  <dl className="kv" style={{ marginTop: 10 }}>
                    <dt>GPU %</dt><dd>{range(stat((s) => s.gpuLoad), '%')}</dd>
                    <dt>GPU °C</dt><dd>{range(stat((s) => s.gpuTemp), '°C')}</dd>
                    <dt>CPU °C</dt><dd>{range(stat((s) => s.cpuTemp), '°C')}</dd>
                    <dt>Disk %</dt><dd>{range(stat((s) => s.diskUsedPct), '%')}</dd>
                  </dl>
                  <div className="muted small">{t('ev.detail.snapNote')}</div>
                </>
              ) : <div className="muted">{t('ev.detail.nosnap')}</div>}

              {detail.related.length > 0 && (
                <>
                  <div className="sep" />
                  <h2>{t('ev.detail.related')}</h2>
                  {detail.related.map((r) => (
                    <div key={r.id} className="small" style={{ marginBottom: 6, cursor: 'pointer' }} onClick={() => setSelected(r.id)}>
                      <SeverityBadge level={r.level} /> {fmt(r.ts)} · {r.processName ?? r.provider}
                    </div>
                  ))}
                </>
              )}
            </>
          )}
        </aside>
      </div>
    </>
  );
}
