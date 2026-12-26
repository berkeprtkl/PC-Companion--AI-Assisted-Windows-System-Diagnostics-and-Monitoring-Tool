import { useEffect, useState } from 'react';
import type { CollectorStatus, HardwareInfo, MetricSample } from '../../shared/types';
import { useI18n } from '../i18n';
import { fmtBytes, SensorText, Sparkline, UsageBar } from '../components/widgets';

const MAX_POINTS = 300; // ~10 min at 2 s

export default function Overview() {
  const { t, locale } = useI18n();
  const [samples, setSamples] = useState<MetricSample[]>([]);
  const [hw, setHw] = useState<HardwareInfo | null>(null);
  const [status, setStatus] = useState<CollectorStatus>({ state: 'idle' });

  useEffect(() => {
    let alive = true;
    void window.companion.getHistory().then((h) => alive && setSamples(h.slice(-MAX_POINTS)));
    const off = window.companion.onSample((s) => setSamples((prev) => [...prev, s].slice(-MAX_POINTS)));
    const loadStatic = async () => {
      const [h, st] = await Promise.all([window.companion.getHardware(), window.companion.getCollectorStatus()]);
      if (alive) { setHw(h); setStatus(st); }
    };
    void loadStatic();
    const iv = setInterval(() => void loadStatic(), 10_000);
    return () => { alive = false; off(); clearInterval(iv); };
  }, []);

  const last = samples[samples.length - 1];
  const val = (pick: (s: MetricSample) => { status: string; value: number | null }) =>
    samples.map((s) => { const v = pick(s); return v.status === 'ok' ? v.value : null; });
  const time = (ms: number) => new Date(ms).toLocaleTimeString(locale);

  return (
    <>
      <div className="page-head">
        <h1>{t('ov.title')}</h1>
        <span className="muted small">{t('ov.updated')}: {last ? time(last.ts) : '—'}</span>
      </div>

      {status.state === 'denied' && <div className="banner denied">{t('ov.collector.denied', { channel: status.channel })}</div>}
      {status.state === 'error' && <div className="banner error">{t('ov.collector.error', { message: status.message })}</div>}

      <div className="grid">
        <section className="card">
          <h2>{t('ov.cpu')}</h2>
          <div className="metric-value"><SensorText v={last?.cpuLoad} unit="%" /></div>
          <Sparkline values={val((s) => s.cpuLoad)} />
          <div className="metric-row"><span className="muted">{t('ov.clockSpeed')}</span><b><SensorText v={last?.cpuSpeedGhz} unit=" GHz" digits={2} /></b></div>
          <div className="metric-row"><span className="muted">{t('ov.temp')}</span><b><SensorText v={last?.cpuTemp} unit="°C" digits={1} /></b></div>
        </section>

        <section className="card">
          <h2>{t('ov.ram')}</h2>
          <div className="metric-value"><SensorText v={last?.ramUsedPct} unit="%" /></div>
          <Sparkline values={val((s) => s.ramUsedPct)} />
          {last && last.ramTotalBytes > 0 && (
            <>
              <div className="metric-row"><span className="muted">{t('ov.used')}</span><b>{fmtBytes(last.ramUsedBytes)}</b></div>
              <div className="metric-row"><span className="muted">{t('ov.available')}</span><b>{fmtBytes(last.ramTotalBytes - last.ramUsedBytes)}</b></div>
              <div className="metric-row"><span className="muted">{t('ov.total')}</span><b>{fmtBytes(last.ramTotalBytes)}</b></div>
            </>
          )}
        </section>

        <section className="card">
          <h2>{t('ov.gpu')}</h2>
          <div className="metric-value"><SensorText v={last?.gpuLoad} unit="%" /></div>
          <Sparkline values={val((s) => s.gpuLoad)} />
          <div className="metric-row"><span className="muted">{t('ov.temp')}</span><b><SensorText v={last?.gpuTemp} unit="°C" /></b></div>
          <p className="muted small" style={{ marginBottom: 0 }}>{t('ov.gpuNote')}</p>
        </section>

        <section className="card">
          <h2>{t('ov.storageAndMemory')}</h2>
          <h3 style={{ margin: '0 0 8px' }}>{t('ov.ram')}</h3>
          <div className="metric-row" style={{ marginTop: 0 }}>
            <span className="muted">{t('ov.load')}</span>
            <b><SensorText v={last?.ramUsedPct} unit="%" /></b>
          </div>
          <Sparkline values={val((s) => s.ramUsedPct)} />
          {last && last.ramTotalBytes > 0 && (
            <div className="muted small" style={{ marginBottom: 12 }}>
              {t('ov.used')} {fmtBytes(last.ramUsedBytes)} · {t('ov.total')} {fmtBytes(last.ramTotalBytes)}
            </div>
          )}
          <div className="sep" />
          <h3 style={{ margin: '0 0 8px' }}>{t('ov.disk')} (SSD / HDD)</h3>
          {hw?.disks.length ? hw.disks.map((d) => (
            <div key={d.mount} style={{ marginBottom: 12 }}>
              <div className="metric-row" style={{ marginTop: 0 }}><b>{d.mount} {d.fs && d.fs !== d.mount && <span className="muted small">{d.fs}</span>}</b><span>{d.usedPct.toFixed(0)}%</span></div>
              <UsageBar pct={d.usedPct} />
              <div className="muted small">{t('ov.used')} {fmtBytes(d.usedBytes)} · {t('ov.free')} {fmtBytes(d.freeBytes)} · {t('ov.total')} {fmtBytes(d.sizeBytes)}</div>
            </div>
          )) : <span className="sensor-na">{t('sensor.unavailable')}</span>}
        </section>

        <section className="card">
          <h2>{t('ov.hw')}</h2>
          {hw ? (
            <dl className="kv">
              <dt>{t('ov.os')}</dt><dd>{hw.os} ({hw.osBuild})</dd>
              <dt>{t('ov.cpuModel')}</dt><dd>{hw.cpuModel} · {hw.cpuCores}</dd>
              <dt>{t('ov.ramTotal')}</dt><dd>{last && last.ramTotalBytes > 0 ? fmtBytes(last.ramTotalBytes) : t('sensor.unavailable')}</dd>
              <dt>{t('ov.gpuModel')}</dt><dd>{hw.gpuModels.join(', ') || t('common.unknown')}</dd>
              <dt>{t('ov.board')}</dt><dd>{hw.motherboard || t('common.unknown')}</dd>
              <dt>{t('ov.host')}</dt><dd>{hw.hostname}</dd>
            </dl>
          ) : <span className="muted">{t('common.loading')}</span>}
        </section>

        <section className="card">
          <h2>{t('ov.collector')}</h2>
          <p style={{ margin: 0 }}>
            {status.state === 'ok' && <><span className="badge ok">OK</span> {t('ov.collector.ok', { time: time(status.lastScanAt), n: status.newEvents })}</>}
            {status.state === 'idle' && t('ov.collector.idle')}
            {status.state === 'denied' && <><span className="badge denied">!</span> {t('ov.collector.denied', { channel: status.channel })}</>}
            {status.state === 'error' && <><span className="badge error">!</span> {t('ov.collector.error', { message: status.message })}</>}
          </p>
          <p className="muted small" style={{ marginBottom: 0 }}>{t('ov.chart.hint')}</p>
        </section>
      </div>
    </>
  );
}
