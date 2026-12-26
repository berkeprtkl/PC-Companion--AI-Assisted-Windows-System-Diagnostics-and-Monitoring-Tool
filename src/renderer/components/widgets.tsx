import { useI18n } from '../i18n';
import type { Severity, SensorValue } from '../../shared/types';

export function Sparkline({ values, max = 100, color = 'var(--accent)' }: { values: (number | null)[]; max?: number; color?: string }) {
  const { t } = useI18n();
  const pts = values.filter((v): v is number => v !== null);
  if (pts.length < 2) return <div className="spark-empty">{t('sensor.nodata')}</div>;
  const w = 300, h = 56, n = values.length;
  const segs: string[] = [];
  let cur: string[] = [];
  values.forEach((v, i) => {
    if (v === null) { if (cur.length) segs.push(cur.join(' ')); cur = []; return; }
    const x = (i / Math.max(n - 1, 1)) * w;
    const y = h - 2 - (Math.min(Math.max(v, 0), max) / max) * (h - 4);
    cur.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  });
  if (cur.length) segs.push(cur.join(' '));
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img">
      <line x1="0" x2={w} y1={h - 1} y2={h - 1} stroke="var(--border)" />
      {segs.map((s, i) => <polyline key={i} points={s} fill="none" stroke={color} strokeWidth="1.8" vectorEffect="non-scaling-stroke" />)}
    </svg>
  );
}

export function SensorText({ v, unit, digits = 0 }: { v: SensorValue | undefined; unit: string; digits?: number }) {
  const { t } = useI18n();
  if (!v) return <span className="sensor-na">{t('sensor.nodata')}</span>;
  if (v.status === 'ok' && v.value !== null) return <>{v.value.toFixed(digits)}<span className="unit">{unit}</span></>;
  if (v.status === 'denied') return <span className="sensor-denied">{t('sensor.denied')}</span>;
  return <span className="sensor-na">{t('sensor.unavailable')}</span>;
}

export function SeverityBadge({ level }: { level: Severity }) {
  const { t } = useI18n();
  return <span className={`badge ${level}`}>{t(`ev.level.${level}` as const)}</span>;
}

export function UsageBar({ pct }: { pct: number }) {
  const cls = pct >= 90 ? 'err' : pct >= 75 ? 'warn' : '';
  return <div className={`bar ${cls}`}><span style={{ width: `${Math.min(Math.max(pct, 0), 100)}%` }} /></div>;
}

export const fmtBytes = (b: number): string => {
  if (!b) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(b) / Math.log(1024)), u.length - 1);
  return `${(b / 1024 ** i).toFixed(i >= 3 ? 1 : 0)} ${u[i]}`;
};
