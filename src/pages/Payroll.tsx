import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { useDepts } from '../lib/hooks';
import { Badge, Card, Kpi, PageHead, Toggle, download, toCSV } from '../components/ui';
import { computePay, deptById, empById, primaryDeptId, type PayLine } from '../lib/engine';
import { addDays, fmtDateTime, fmtShort, nowISO, round2, today, weekStartOf } from '../lib/dates';
import { audit, fireWebhook } from '../lib/actions';

type Target = 'ADP Workforce Now' | 'UKG Pro' | 'Tyler Munis' | 'Paychex Flex' | 'GL journal (CSV)';
const TARGETS: Target[] = ['ADP Workforce Now', 'UKG Pro', 'Tyler Munis', 'Paychex Flex', 'GL journal (CSV)'];

const DEFAULT_MAP: Record<string, Record<string, string>> = {
  'ADP Workforce Now': { REG: 'REG', OT15: 'OT', DT20: 'DBL', NDIFF: 'SD2', WKND: 'WKD', HOL: 'HOL', CHG: 'CHG', PRE: 'PRC', CALL: 'CBK', HAZ: 'HAZ', VAC: 'VAC', SICK: 'SCK', COMP: 'CMP', PAR: 'PRL', FMLA: 'FML' },
  'UKG Pro': { REG: 'Regular', OT15: 'Overtime', DT20: 'DoubleTime', NDIFF: 'NightDiff', WKND: 'WeekendDiff', HOL: 'HolidayPrem', CHG: 'ChargePrem', PRE: 'PreceptorPrem', CALL: 'CallBack', HAZ: 'Hazard', VAC: 'PTO-Vac', SICK: 'PTO-Sick', COMP: 'CompUsed', PAR: 'Parental', FMLA: 'FMLA-Unpaid' },
  'Tyler Munis': { REG: '100', OT15: '210', DT20: '220', NDIFF: '310', WKND: '320', HOL: '330', CHG: '340', PRE: '350', CALL: '360', HAZ: '370', VAC: '500', SICK: '510', COMP: '520', PAR: '530', FMLA: '590' },
  'Paychex Flex': { REG: 'Hourly', OT15: 'Overtime', DT20: 'Double Time', NDIFF: 'Shift Diff', WKND: 'Weekend', HOL: 'Holiday', CHG: 'Charge', PRE: 'Preceptor', CALL: 'Call Back', HAZ: 'Hazard', VAC: 'Vacation', SICK: 'Sick', COMP: 'Comp', PAR: 'Parental', FMLA: 'FMLA' },
  'GL journal (CSV)': {},
};

export default function Payroll() {
  const { s, cfg, act, can, me, money, toast } = useStore();
  const depts = useDepts();
  const [ws, setWs] = useState(addDays(weekStartOf(today()), -7));
  const [biweekly, setBiweekly] = useState(false);
  const [target, setTarget] = useState<Target>('ADP Workforce Now');
  const [onlyLocked, setOnlyLocked] = useState(true);
  const [map, setMap] = useState(DEFAULT_MAP);
  const ids = new Set(depts.map((d) => d.id));
  const weeks = biweekly ? [ws, addDays(ws, 7)] : [ws];
  const staff = s.employees.filter((e) => e.assignments.length && ids.has(primaryDeptId(s, e)));

  const data = useMemo(() => staff.map((e) => {
    const locked = weeks.every((w) => s.timesheets.find((t) => t.key === `${e.id}|${w}`)?.locked);
    const lines: PayLine[] = weeks.flatMap((w) => computePay(s, cfg, e.id, w, 'actual').lines);
    return { e, locked, lines, gross: round2(lines.reduce((a, l) => a + l.amount, 0)), hours: round2(lines.filter((l) => ['REG', 'OT15', 'DT20'].includes(l.code)).reduce((a, l) => a + l.hours, 0)) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [s, cfg, ws, biweekly, depts.length]);

  const included = data.filter((r) => r.locked || !onlyLocked);
  const lockedCount = data.filter((r) => r.locked).length;
  const total = included.reduce((a, r) => a + r.gross, 0);
  const codes = Array.from(new Set(included.flatMap((r) => r.lines.map((l) => l.code))));

  const buildFile = () => {
    const m = map[target];
    const rows: (string | number)[][] = [];
    const period = `${ws}_${addDays(ws, biweekly ? 13 : 6)}`;
    if (target === 'ADP Workforce Now') {
      rows.push(['Co Code', 'Batch ID', 'File #', 'Temp Dept', 'Hours Code', 'Hours', 'Rate', 'Earnings Amount']);
      for (const r of included) for (const l of r.lines) rows.push(['RVB', `SHF${ws.replace(/-/g, '')}`, r.e.badge.slice(1), deptById(s, l.departmentId).costCenter, m[l.code] ?? l.code, l.hours, l.rate, l.amount]);
      return { name: `ADP_EPI_${period}.csv`, body: toCSV(rows) };
    }
    if (target === 'UKG Pro') {
      rows.push(['EmployeeNumber', 'PayCode', 'Hours', 'Rate', 'Amount', 'LaborLevel', 'GLAccount', 'WorkDate']);
      for (const r of included) for (const l of r.lines) rows.push([r.e.badge, m[l.code] ?? l.code, l.hours, l.rate, l.amount, deptById(s, l.departmentId).costCenter, l.gl, ws]);
      return { name: `UKG_Import_${period}.csv`, body: toCSV(rows) };
    }
    if (target === 'Tyler Munis') {
      const out = ['EMPNO|EARNCODE|HOURS|RATE|AMOUNT|GLACCT|PERIODEND'];
      for (const r of included) for (const l of r.lines) out.push([r.e.badge, m[l.code] ?? l.code, l.hours.toFixed(2), l.rate.toFixed(4), l.amount.toFixed(2), l.gl, addDays(ws, biweekly ? 13 : 6)].join('|'));
      return { name: `MUNIS_TIME_${period}.txt`, body: out.join('\n') };
    }
    if (target === 'Paychex Flex') {
      rows.push(['Client ID', 'Worker ID', 'Org', 'Pay Component', 'Hours', 'Rate', 'Amount', 'Check Seq']);
      for (const r of included) for (const l of r.lines) rows.push(['0071-RVB', r.e.badge, deptById(s, l.departmentId).costCenter, m[l.code] ?? l.code, l.hours, l.rate, l.amount, 1]);
      return { name: `Paychex_${period}.csv`, body: toCSV(rows) };
    }
    const gl: Record<string, { cc: string; amt: number; grant?: string }> = {};
    for (const r of included) for (const l of r.lines) {
      const k = `${l.gl}|${l.departmentId}`;
      gl[k] = gl[k] ?? { cc: deptById(s, l.departmentId).costCenter, amt: 0, grant: l.grantId ? s.grants.find((g) => g.id === l.grantId)?.code : '' };
      gl[k].amt += l.amount;
    }
    rows.push(['GL Account', 'Cost Center', 'Grant', 'Debit', 'Credit', 'Description']);
    for (const [k, v] of Object.entries(gl)) rows.push([k.split('|')[0], v.cc, v.grant ?? '', round2(v.amt), '', `Labor accrual ${period}`]);
    rows.push(['2100-ACCRUED-PAYROLL', '', '', '', round2(total), `Labor accrual ${period}`]);
    return { name: `GL_Journal_${period}.csv`, body: toCSV(rows) };
  };

  const exportFile = () => {
    const f = buildFile();
    download(f.name, f.body, target === 'Tyler Munis' ? 'text/plain' : 'text/csv');
    act('Payroll export', (d) => {
      audit(d, me.id, `Payroll export (${target})`, 'Payroll', `${included.length} employees · ${f.name} · ${round2(total)}`);
      const integ = d.integrations.find((i) => target.startsWith(i.name.split(' ')[0]));
      if (integ) { integ.lastSync = nowISO(); integ.log.unshift({ at: nowISO(), ok: true, msg: `${integ.method === 'SFTP' ? 'SFTP upload' : 'API batch'} ${f.name} · ${included.length} employees accepted` }); }
      fireWebhook(d, 'payroll.exported', f.name);
    }, { silent: true });
    toast(`Exported ${f.name}`);
  };

  const history = s.audit.filter((a) => a.category === 'Payroll').slice(0, 8);

  return (
    <div>
      <PageHead
        title="Payroll prep"
        sub="Approved hours map to pay codes and GL accounts, then export to your payroll system. Shiftora prepares payroll; your payroll system pays it."
        actions={<>
          <div className="btn-group"><button className="btn" onClick={() => setWs(addDays(ws, -7))}>‹</button><button className="btn">Period {fmtShort(ws)} – {fmtShort(addDays(ws, biweekly ? 13 : 6))}</button><button className="btn" onClick={() => setWs(addDays(ws, 7))}>›</button></div>
          <Toggle checked={biweekly} onChange={setBiweekly} label="Biweekly" />
        </>}
      />
      <div className="kpis">
        <Kpi label="Timesheets locked" value={`${lockedCount}/${data.length}`} tone={lockedCount < data.length ? 'amber' : 'green'} sub={lockedCount < data.length ? 'unlocked are excluded' : 'ready to export'} />
        <Kpi label="Employees in file" value={included.length} />
        <Kpi label="Gross earnings" value={money(total)} />
        <Kpi label="Pay codes used" value={codes.length} sub={codes.join(' · ')} />
      </div>

      <Card title="Export" actions={<>
        <select value={target} onChange={(e) => setTarget(e.target.value as Target)}>{TARGETS.map((t) => <option key={t}>{t}</option>)}</select>
        <Toggle checked={onlyLocked} onChange={setOnlyLocked} label="Locked timesheets only" />
        <button className="btn primary" disabled={!can('payroll.export') || !included.length} onClick={exportFile}>⇪ Export file</button>
      </>}>
        {!can('payroll.export') && <p className="muted small">You can preview. Exporting requires the Payroll role.</p>}
        {target !== 'GL journal (CSV)' && (
          <details>
            <summary>Pay-code mapping for {target}</summary>
            <div className="map-grid">
              {Object.keys(DEFAULT_MAP['ADP Workforce Now']).map((c) => (
                <label key={c}><b>{c}</b> → <input value={map[target][c] ?? ''} onChange={(e) => setMap({ ...map, [target]: { ...map[target], [c]: e.target.value } })} /></label>
              ))}
            </div>
          </details>
        )}
        <div className="table-scroll">
          <table className="tbl">
            <thead><tr><th>Employee</th><th>ID</th><th>Status</th><th>Code</th><th>Target code</th><th>Hours</th><th>Rate</th><th>Amount</th><th>GL</th><th>Cost center</th><th>Grant</th></tr></thead>
            <tbody>
              {data.map((r) => r.lines.map((l, i) => (
                <tr key={r.e.id + i} className={r.locked || !onlyLocked ? '' : 'excluded'}>
                  <td>{i === 0 ? <b>{r.e.name}</b> : ''}</td>
                  <td>{i === 0 ? r.e.badge : ''}</td>
                  <td>{i === 0 ? (r.locked ? <Badge tone="purple">locked</Badge> : <Badge tone="amber">not locked</Badge>) : ''}</td>
                  <td>{l.code}</td><td className="muted">{map[target][l.code] ?? '—'}</td>
                  <td>{l.hours}</td><td>${l.rate.toFixed(2)}</td><td>${l.amount.toFixed(2)}</td>
                  <td className="small">{l.gl}</td><td className="small">{deptById(s, l.departmentId).costCenter}</td>
                  <td className="small">{l.grantId ? s.grants.find((g) => g.id === l.grantId)?.code : ''}</td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Export history">
        <table className="tbl">
          <thead><tr><th>When</th><th>By</th><th>Action</th><th>Detail</th></tr></thead>
          <tbody>{history.map((a) => <tr key={a.id}><td>{fmtDateTime(a.at)}</td><td>{empById(s, a.actorId)?.name}</td><td>{a.action}</td><td className="small">{a.detail}</td></tr>)}</tbody>
        </table>
      </Card>
    </div>
  );
}
