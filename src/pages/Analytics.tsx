import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { useDepts } from '../lib/hooks';
import { Badge, Card, Field, PageHead, download, printReport, toCSV, toExcel } from '../components/ui';
import { computePay, deptById, empById, posById, primaryAssignment, punchHours, toLocalDate } from '../lib/engine';
import { addDays, fmtShort, nowISO, round1, shiftHours, today, uid, weekStartOf } from '../lib/dates';
import { audit, notify } from '../lib/actions';
import type { ReportDimension, ReportMeasure, SavedReport, State, Config } from '../types';

const DIM_LABEL: Record<ReportDimension, string> = { department: 'Department', position: 'Position', employee: 'Employee', workerType: 'Worker type', date: 'Date / week', entity: 'Entity' };
const MEASURE_LABEL: Record<ReportMeasure, string> = { scheduledHours: 'Scheduled hours', workedHours: 'Worked hours', otHours: 'Overtime hours (OT + DT)', laborCost: 'Labor cost ($)', openShifts: 'Open shifts', shiftCount: 'Shift count', leaveHours: 'Leave hours' };
const RANGE_LABEL = { thisWeek: 'This week', lastWeek: 'Last week', next2Weeks: 'Next 2 weeks', last4Weeks: 'Last 4 weeks' };
const NEXT_DIM: Partial<Record<ReportDimension, ReportDimension>> = { entity: 'department', department: 'position', position: 'employee', workerType: 'employee' };

interface Fact { department: string; position: string; employee: string; workerType: string; date: string; entity: string; value: number; deptId: string; }

function rangeOf(r: SavedReport['range']): [string, string] {
  const ws = weekStartOf(today());
  switch (r) {
    case 'thisWeek': return [ws, addDays(ws, 7)];
    case 'lastWeek': return [addDays(ws, -7), ws];
    case 'next2Weeks': return [today(), addDays(today(), 14)];
    case 'last4Weeks': return [addDays(ws, -28), ws];
  }
}

export function runReport(s: State, cfg: Config, rp: SavedReport, deptIds: Set<string>) {
  const [from, to] = rangeOf(rp.range);
  const facts: Fact[] = [];
  const keep = (deptId: string) => deptIds.has(deptId) && (!rp.departmentId || rp.departmentId === deptId);
  const base = (deptId: string, posId: string, empId: string | null, date: string) => {
    const d = deptById(s, deptId);
    const e = empById(s, empId);
    return { department: d.name, deptId, position: posById(s, posId).name, employee: e?.name ?? 'Unassigned', workerType: e?.type ?? '—', date, entity: s.entities.find((x) => x.id === d.entityId)?.name ?? '' };
  };
  if (['scheduledHours', 'openShifts', 'shiftCount'].includes(rp.measure)) {
    for (const sh of s.shifts) {
      if (sh.date < from || sh.date >= to) continue;
      const deptId = posById(s, sh.positionId).departmentId;
      if (!keep(deptId)) continue;
      const v = rp.measure === 'scheduledHours' ? (sh.employeeId ? shiftHours(sh) : 0) : rp.measure === 'openShifts' ? (sh.employeeId ? 0 : 1) : 1;
      facts.push({ ...base(deptId, sh.positionId, sh.employeeId, sh.date), value: v });
    }
  } else if (rp.measure === 'workedHours') {
    for (const p of s.punches) {
      const d = toLocalDate(p.in);
      if (d < from || d >= to || !p.out) continue;
      const sh = s.shifts.find((x) => x.id === p.shiftId);
      const e = empById(s, p.employeeId)!;
      const posId = sh?.positionId ?? primaryAssignment(e)?.positionId;
      if (!posId) continue;
      const deptId = posById(s, posId).departmentId;
      if (!keep(deptId)) continue;
      facts.push({ ...base(deptId, posId, p.employeeId, d), value: punchHours(p) });
    }
  } else if (rp.measure === 'leaveHours') {
    for (const l of s.leaves) {
      if (l.status !== 'approved') continue;
      const e = empById(s, l.employeeId)!;
      const pa = primaryAssignment(e);
      if (!pa) continue;
      const deptId = posById(s, pa.positionId).departmentId;
      if (!keep(deptId)) continue;
      for (let d = l.start; d <= l.end; d = addDays(d, 1)) if (d >= from && d < to) facts.push({ ...base(deptId, pa.positionId, e.id, d), value: l.hoursPerDay });
    }
  } else {
    const weeks: string[] = [];
    for (let w = weekStartOf(from); w < to; w = addDays(w, 7)) weeks.push(w);
    for (const e of s.employees) {
      const pa = primaryAssignment(e);
      if (!pa) continue;
      for (const w of weeks) {
        const pay = computePay(s, cfg, e.id, w, w < weekStartOf(today()) ? 'actual' : 'scheduled');
        for (const l of pay.lines) {
          if (!keep(l.departmentId)) continue;
          const v = rp.measure === 'laborCost' ? l.amount : (l.code === 'OT15' || l.code === 'DT20' ? l.hours : 0);
          if (v) facts.push({ ...base(l.departmentId, pa.positionId, e.id, w), value: v });
        }
      }
    }
  }
  const groups: Record<string, number> = {};
  for (const f of facts) groups[f[rp.dimension]] = (groups[f[rp.dimension]] ?? 0) + f.value;
  const rows = Object.entries(groups).map(([k, v]) => ({ key: k, value: Math.round(v * 100) / 100 }));
  rows.sort((a, b) => (rp.dimension === 'date' ? a.key.localeCompare(b.key) : b.value - a.value));
  return { rows, total: rows.reduce((a, r) => a + r.value, 0), facts };
}

export default function Analytics() {
  const { s, cfg, act, me, money, toast } = useStore();
  const depts = useDepts();
  const ids = new Set(depts.map((d) => d.id));
  const [rp, setRp] = useState<SavedReport>(s.reports[0] ?? { id: uid('rp'), name: 'New report', dimension: 'department', measure: 'scheduledHours', departmentId: '', range: 'thisWeek', chart: 'bar' });
  const [crumbs, setCrumbs] = useState<string[]>([]);
  const res = useMemo(() => runReport(s, cfg, rp, ids), [s, cfg, rp, depts.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const isMoney = rp.measure === 'laborCost';
  const fmt = (v: number) => (isMoney ? money(v) : String(round1(v)));
  const maxV = Math.max(1, ...res.rows.map((r) => r.value));
  const table: (string | number)[][] = [[DIM_LABEL[rp.dimension], MEASURE_LABEL[rp.measure]], ...res.rows.map((r) => [r.key, r.value]), ['Total', Math.round(res.total * 100) / 100]];

  const drill = (key: string) => {
    const next = NEXT_DIM[rp.dimension];
    if (!next) return;
    if (rp.dimension === 'department') {
      const d = s.departments.find((x) => x.name === key);
      setRp({ ...rp, dimension: next, departmentId: d?.id ?? '' });
    } else setRp({ ...rp, dimension: next });
    setCrumbs([...crumbs, `${DIM_LABEL[rp.dimension]}: ${key}`]);
  };

  const save = () => {
    act('Report saved', (d) => {
      const i = d.reports.findIndex((x) => x.id === rp.id);
      if (i >= 0) d.reports[i] = rp; else d.reports.push(rp);
    }, { category: 'Analytics', detail: rp.name });
    toast('Report saved');
  };

  const runScheduled = () => {
    act('Scheduled report distributed', (d) => {
      const x = d.reports.find((y) => y.id === rp.id);
      if (x) x.lastRun = nowISO();
      audit(d, me.id, `Report "${rp.name}" sent`, 'Analytics', `${rp.schedule?.format} → ${rp.schedule?.recipients}`);
      d.notifications.unshift({ id: uid('n'), at: nowISO(), to: me.id, channels: ['email'], subject: `Report: ${rp.name}`, body: `${rp.schedule?.format} attached · total ${fmt(res.total)}`, lang: 'en', kind: 'report', read: false });
      void notify;
    }, { silent: true });
    toast(`"${rp.name}" emailed to ${rp.schedule?.recipients}`);
  };

  return (
    <div>
      <PageHead title="Analytics" sub="Live dashboards with drill-down, a custom report builder, scheduled distribution, and exports to PDF, CSV, Excel, Power BI and Tableau." />
      <div className="split analytics">
        <div className="list-col">
          <button className="btn small" onClick={() => { setRp({ id: uid('rp'), name: 'New report', dimension: 'department', measure: 'scheduledHours', departmentId: '', range: 'thisWeek', chart: 'bar' }); setCrumbs([]); }}>+ New report</button>
          {s.reports.map((r) => (
            <button key={r.id} className={`list-item ${rp.id === r.id ? 'sel' : ''}`} onClick={() => { setRp(r); setCrumbs([]); }}>
              <b>{r.name}</b>
              <div className="muted small">{MEASURE_LABEL[r.measure]} by {DIM_LABEL[r.dimension].toLowerCase()}</div>
              {r.schedule && <Badge tone="teal">{r.schedule.freq} · {r.schedule.format}</Badge>}
            </button>
          ))}
        </div>
        <div className="detail-col">
          <Card title={<input className="title-input" value={rp.name} onChange={(e) => setRp({ ...rp, name: e.target.value })} />} actions={<button className="btn small" onClick={save}>Save</button>}>
            <div className="form-grid four">
              <Field label="Measure"><select value={rp.measure} onChange={(e) => setRp({ ...rp, measure: e.target.value as ReportMeasure })}>{Object.entries(MEASURE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              <Field label="Group by"><select value={rp.dimension} onChange={(e) => { setRp({ ...rp, dimension: e.target.value as ReportDimension }); setCrumbs([]); }}>{Object.entries(DIM_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              <Field label="Department"><select value={rp.departmentId} onChange={(e) => setRp({ ...rp, departmentId: e.target.value })}><option value="">All in scope</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
              <Field label="Range"><select value={rp.range} onChange={(e) => setRp({ ...rp, range: e.target.value as SavedReport['range'] })}>{Object.entries(RANGE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            </div>
            <div className="row gap wrap">
              <div className="btn-group">
                <button className={`btn small ${rp.chart === 'bar' ? 'active' : ''}`} onClick={() => setRp({ ...rp, chart: 'bar' })}>Chart</button>
                <button className={`btn small ${rp.chart === 'table' ? 'active' : ''}`} onClick={() => setRp({ ...rp, chart: 'table' })}>Table</button>
              </div>
              {crumbs.length > 0 && <span className="crumbs">{crumbs.join(' › ')} <button className="link" onClick={() => { setCrumbs([]); setRp({ ...rp, dimension: 'department', departmentId: '' }); }}>reset drill</button></span>}
              <span className="spacer" />
              <button className="btn small" onClick={() => printReport(rp.name, table)}>PDF</button>
              <button className="btn small" onClick={() => download(`${rp.name}.csv`, toCSV(table), 'text/csv')}>CSV</button>
              <button className="btn small" onClick={() => download(`${rp.name}.xls`, toExcel(table, rp.name.slice(0, 30)), 'application/vnd.ms-excel')}>Excel</button>
              <button className="btn small" onClick={() => { download(`${rp.name}_powerbi.csv`, toCSV([['entity', 'department', 'position', 'employee', 'workerType', 'date', 'measure', 'value'], ...res.facts.map((f) => [f.entity, f.department, f.position, f.employee, f.workerType, f.date, rp.measure, f.value])]), 'text/csv'); toast('Power BI dataset exported (flat fact table)'); }}>Power BI</button>
              <button className="btn small" onClick={() => { download(`${rp.name}_tableau.csv`, toCSV([['Entity', 'Department', 'Position', 'Employee', 'Worker Type', 'Date', MEASURE_LABEL[rp.measure]], ...res.facts.map((f) => [f.entity, f.department, f.position, f.employee, f.workerType, f.date, f.value])]), 'text/csv'); toast('Tableau extract exported'); }}>Tableau</button>
            </div>
            <div className="report-total">Total: <b>{fmt(res.total)}</b> · {res.rows.length} groups{NEXT_DIM[rp.dimension] && <span className="muted"> · click a bar to drill into {DIM_LABEL[NEXT_DIM[rp.dimension]!].toLowerCase()}</span>}</div>
            {rp.chart === 'bar' ? (
              <div className="hbars">
                {res.rows.map((r) => (
                  <button key={r.key} className="hbar" onClick={() => drill(r.key)} disabled={!NEXT_DIM[rp.dimension]}>
                    <span className="hbar-label">{rp.dimension === 'date' ? fmtShort(r.key) : r.key}</span>
                    <span className="hbar-track"><span className="hbar-fill" style={{ width: `${(r.value / maxV) * 100}%` }} /></span>
                    <span className="hbar-val">{fmt(r.value)}</span>
                  </button>
                ))}
                {res.rows.length === 0 && <p className="muted">No data for this selection.</p>}
              </div>
            ) : (
              <table className="tbl"><thead><tr>{table[0].map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{table.slice(1).map((r, i) => <tr key={i} className="clickable" onClick={() => i < res.rows.length && drill(String(r[0]))}><td>{r[0]}</td><td>{isMoney ? money(Number(r[1])) : r[1]}</td></tr>)}</tbody></table>
            )}
          </Card>
          <Card title="Scheduled distribution">
            <div className="form-grid four">
              <Field label="Frequency"><select value={rp.schedule?.freq ?? ''} onChange={(e) => setRp({ ...rp, schedule: e.target.value ? { freq: e.target.value as 'Weekly', recipients: rp.schedule?.recipients ?? '', format: rp.schedule?.format ?? 'PDF', nextRun: addDays(today(), 7) } : undefined })}><option value="">Not scheduled</option><option>Daily</option><option>Weekly</option><option>Monthly</option></select></Field>
              <Field label="Format"><select disabled={!rp.schedule} value={rp.schedule?.format ?? 'PDF'} onChange={(e) => rp.schedule && setRp({ ...rp, schedule: { ...rp.schedule, format: e.target.value as 'PDF' } })}><option>PDF</option><option>CSV</option><option>Excel</option></select></Field>
              <Field label="Recipients"><input disabled={!rp.schedule} value={rp.schedule?.recipients ?? ''} onChange={(e) => rp.schedule && setRp({ ...rp, schedule: { ...rp.schedule, recipients: e.target.value } })} placeholder="name@org, …" /></Field>
              <Field label="Next run"><input disabled value={rp.schedule?.nextRun ?? ''} /></Field>
            </div>
            <div className="row gap"><button className="btn small" onClick={save}>Save schedule</button>{rp.schedule && <button className="btn small ghost" onClick={runScheduled}>Send now</button>}{rp.lastRun && <span className="muted small">Last sent {new Date(rp.lastRun).toLocaleString()}</span>}</div>
          </Card>
        </div>
      </div>
    </div>
  );
}
