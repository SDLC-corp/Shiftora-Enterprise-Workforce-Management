import { useEffect, type ReactNode } from 'react';
import type { Violation } from '../lib/engine';

export function Modal({ title, onClose, children, footer, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true">
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export const Badge = ({ children, tone = 'gray', title }: { children: ReactNode; tone?: 'gray' | 'green' | 'red' | 'amber' | 'blue' | 'teal' | 'purple'; title?: string }) => (
  <span className={`badge ${tone}`} title={title}>{children}</span>
);

export const Kpi = ({ label, value, sub, tone, onClick }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'red' | 'amber' | 'green'; onClick?: () => void }) => (
  <div className={`kpi ${tone ?? ''} ${onClick ? 'clickable' : ''}`} onClick={onClick} role={onClick ? 'button' : undefined}>
    <div className="kpi-label">{label}</div>
    <div className="kpi-value">{value}</div>
    {sub && <div className="kpi-sub">{sub}</div>}
  </div>
);

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} className={value === t.id ? 'active' : ''} onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>;

export const Card = ({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={`card ${className ?? ''}`}>
    {(title || actions) && (
      <div className="card-head">
        {title && <h3>{title}</h3>}
        {actions && <div className="card-actions">{actions}</div>}
      </div>
    )}
    {children}
  </section>
);

export const PageHead = ({ title, sub, actions }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode }) => (
  <div className="page-head">
    <div>
      <h1>{title}</h1>
      {sub && <p className="muted">{sub}</p>}
    </div>
    {actions && <div className="page-actions">{actions}</div>}
  </div>
);

export function ViolationList({ v, compact }: { v: Violation[]; compact?: boolean }) {
  if (!v.length) return <div className="ok-line">✓ All labor rules pass</div>;
  return (
    <ul className={`violations ${compact ? 'compact' : ''}`}>
      {v.map((x, i) => (
        <li key={i} className={x.severity}>
          <span className="sev">{x.severity === 'block' ? 'HARD STOP' : 'WARNING'}</span>
          <span><b>{x.rule}</b> <span className="muted">· {x.layer}</span><br />{x.message}{x.citation && <span className="muted"> · {x.citation}</span>}</span>
        </li>
      ))}
    </ul>
  );
}

export function Bar({ value, max, tone }: { value: number; max: number; tone?: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return <div className="bar"><div className={`bar-fill ${tone ?? ''}`} style={{ width: `${pct}%` }} /></div>;
}

export function download(filename: string, content: string, mime = 'text/plain') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const toCSV = (rows: (string | number)[][]) =>
  rows.map((r) => r.map((c) => {
    const s = String(c ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',')).join('\n');

/** Excel-compatible spreadsheet (SpreadsheetML via HTML table) */
export const toExcel = (rows: (string | number)[][], sheet = 'Sheet1') =>
  `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="utf-8"><!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>${sheet}</x:Name></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]--></head><body><table>${rows
    .map((r, i) => `<tr>${r.map((c) => (i === 0 ? `<th>${c}</th>` : `<td>${c}</td>`)).join('')}</tr>`)
    .join('')}</table></body></html>`;

export function printReport(title: string, rows: (string | number)[][]) {
  const w = window.open('', '_blank');
  if (!w) return;
  w.document.write(`<!doctype html><html><head><title>${title}</title><style>body{font-family:system-ui,sans-serif;padding:24px;color:#111}h1{font-size:20px}table{border-collapse:collapse;width:100%;font-size:12px}th,td{border:1px solid #ccc;padding:6px 8px;text-align:left}th{background:#f1f5f4}.foot{margin-top:16px;color:#666;font-size:11px}</style></head><body><h1>${title}</h1><table>${rows
    .map((r, i) => `<tr>${r.map((c) => (i === 0 ? `<th>${c}</th>` : `<td>${c}</td>`)).join('')}</tr>`)
    .join('')}</table><div class="foot">Generated by Shiftora · ${new Date().toLocaleString()}</div><script>window.onload=()=>window.print()</script></body></html>`);
  w.document.close();
}

export const Avatar = ({ name, size = 28 }: { name: string; size?: number }) => {
  const initials = name.split(' ').map((p) => p[0]).slice(0, 2).join('');
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.4, background: `hsl(${h} 45% 88%)`, color: `hsl(${h} 45% 28%)` }}>
      {initials}
    </span>
  );
};

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export const Toggle = ({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; disabled?: boolean }) => (
  <label className={`toggle ${disabled ? 'disabled' : ''}`}>
    <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    <span className="track"><span className="thumb" /></span>
    {label && <span>{label}</span>}
  </label>
);
