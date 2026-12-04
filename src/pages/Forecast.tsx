import { Fragment, useMemo, useState } from 'react';
import { useStore } from '../store';
import { useDepts } from '../lib/hooks';
import { Badge, Card, Field, PageHead, Empty } from '../components/ui';
import { forecast, type ForecastRow } from '../lib/engine';
import { addDays, fmtDow, fmtShort, nowISO, today, uid } from '../lib/dates';

const SOURCES: Record<string, string> = {
  Hospital: 'EHR ADT feed (admissions / discharges / transfers), 13-week history',
  'Fire/EMS': 'CAD 911 incident history, 3-year seasonal model',
  Parks: 'Turnstile counts + weather forecast + event calendar',
  Dining: 'POS transactions + class timetable + enrollment',
};

export default function Forecast() {
  const { s, act, can, me, toast } = useStore();
  const depts = useDepts();
  const [deptId, setDeptId] = useState(depts[0]?.id ?? '');
  const [mult, setMult] = useState(1);
  const [horizon, setHorizon] = useState(14);
  const [open, setOpen] = useState<string | null>(null);
  const [ev, setEv] = useState({ date: addDays(today(), 7), label: '', uplift: 20 });
  const dept = depts.find((d) => d.id === deptId) ?? depts[0];
  const rows = useMemo<ForecastRow[]>(() => (dept ? Array.from({ length: horizon }, (_, i) => forecast(s, dept, addDays(today(), i), mult)) : []), [s, dept, mult, horizon]);
  if (!dept) return <Empty>No departments in scope.</Empty>;

  const decision = (date: string) => s.forecastDecisions.find((d) => d.key === `${dept.id}|${date}`);
  const maxV = Math.max(...rows.map((r) => Math.max(r.recommended, r.scheduled)), 1);
  const gapTotal = rows.reduce((a, r) => a + Math.max(0, r.gap), 0);
  const tpl = dept.kind === 'Fire/EMS' ? ['07:00', '07:00'] : dept.kind === 'Parks' ? ['10:00', '18:00'] : ['07:00', '19:00'];
  const pos = s.positions.find((p) => p.departmentId === dept.id)!;

  const approve = (r: ForecastRow) => {
    act('Forecast recommendation approved', (d) => {
      d.forecastDecisions = d.forecastDecisions.filter((x) => x.key !== `${dept.id}|${r.date}`);
      d.forecastDecisions.push({ key: `${dept.id}|${r.date}`, status: 'approved', by: me.id, at: nowISO(), recommended: r.recommended });
      for (let i = 0; i < r.gap; i++) {
        d.shifts.push({ id: uid('sh'), date: r.date, start: tpl[0], end: tpl[1], positionId: pos.id, employeeId: null, status: 'open', bids: [], premiums: [], openReason: `Demand spike – forecast (${r.reasons[0]})` });
      }
    }, { category: 'Forecast', detail: `${dept.name} ${r.date}: +${Math.max(0, r.gap)} shifts` });
    toast(r.gap > 0 ? `${r.gap} open shifts posted for ${fmtShort(r.date)}` : 'Recommendation approved');
  };
  const dismiss = (r: ForecastRow) => act('Forecast recommendation dismissed', (d) => {
    d.forecastDecisions = d.forecastDecisions.filter((x) => x.key !== `${dept.id}|${r.date}`);
    d.forecastDecisions.push({ key: `${dept.id}|${r.date}`, status: 'dismissed', by: me.id, at: nowISO(), recommended: r.recommended });
  }, { category: 'Forecast' });

  const W = 1300;
  const H = 230;
  const bw = W / rows.length;

  return (
    <div>
      <PageHead
        title="Forecasting & planning"
        sub="Staffing recommendations from demand drivers. Every recommendation shows its reasons, and a manager approves it before any shift is posted."
        actions={<select value={dept.id} onChange={(e) => setDeptId(e.target.value)}>{depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>}
      />
      <div className="grid2">
        <Card title="What-if demand">
          <Field label={`Demand adjustment ×${mult.toFixed(2)} (${mult >= 1 ? '+' : ''}${Math.round((mult - 1) * 100)}%)`}>
            <input type="range" min={0.6} max={1.6} step={0.05} value={mult} onChange={(e) => setMult(Number(e.target.value))} />
          </Field>
          <div className="row gap">
            <Field label="Horizon"><select value={horizon} onChange={(e) => setHorizon(Number(e.target.value))}><option value={7}>7 days</option><option value={14}>14 days</option><option value={28}>28 days</option></select></Field>
            <div className="kpi-mini"><span>Driver</span><b>{dept.demandDriver}</b></div>
            <div className="kpi-mini"><span>Ratio</span><b>1 : {dept.unitsPerStaff}</b></div>
            <div className={`kpi-mini ${gapTotal ? 'amber' : ''}`}><span>Shift gap</span><b>{gapTotal}</b></div>
          </div>
          <p className="muted small">Source: {SOURCES[dept.kind]}</p>
        </Card>
        <Card title="Demand events">
          <ul className="plain">
            {dept.events.map((e, i) => <li key={i}>★ {fmtShort(e.date)} · {e.label} <Badge tone="purple">+{Math.round(e.uplift * 100)}%</Badge>
              {can('forecast.approve') && <button className="link" onClick={() => act('Demand event removed', (d) => { d.departments.find((x) => x.id === dept.id)!.events.splice(i, 1); }, { category: 'Forecast' })}> remove</button>}</li>)}
            {dept.events.length === 0 && <li className="muted">No events.</li>}
          </ul>
          {can('forecast.approve') && (
            <div className="row gap wrap">
              <input type="date" value={ev.date} onChange={(e) => setEv({ ...ev, date: e.target.value })} />
              <input placeholder="Event (e.g. heat wave)" value={ev.label} onChange={(e) => setEv({ ...ev, label: e.target.value })} />
              <input type="number" value={ev.uplift} onChange={(e) => setEv({ ...ev, uplift: Number(e.target.value) })} style={{ width: 70 }} />%
              <button className="btn small" disabled={!ev.label} onClick={() => { act('Demand event added', (d) => { d.departments.find((x) => x.id === dept.id)!.events.push({ date: ev.date, label: ev.label, uplift: ev.uplift / 100 }); }, { category: 'Forecast', detail: ev.label }); setEv({ ...ev, label: '' }); }}>Add</button>
            </div>
          )}
        </Card>
      </div>

      <Card title="Recommended vs scheduled shifts">
        <svg viewBox={`0 0 ${W} ${H + 30}`} className="chart" role="img" aria-label="Forecast chart">
          <defs>
            <linearGradient id="gBlue" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2a63ff" /><stop offset=".6" stopColor="#6f98ff" /><stop offset="1" stopColor="#dbe6ff" /></linearGradient>
            <linearGradient id="gPink" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ec3a83" /><stop offset="1" stopColor="#fbd3e4" /></linearGradient>
            <pattern id="hatchW" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2.2" height="9" fill="rgba(255,255,255,.6)" /></pattern>
          </defs>
          {rows.map((r, i) => {
            const x = i * bw;
            const hr = (r.recommended / maxV) * H;
            const hs = (r.scheduled / maxV) * H;
            return (
              <g key={r.date}>
                <rect x={x + bw * 0.15} y={H - hs} width={bw * 0.7} height={hs} fill={r.gap > 0 ? 'url(#gPink)' : 'url(#gBlue)'} rx={4}><title>{`${r.date}: scheduled ${r.scheduled}, recommended ${r.recommended}`}</title></rect>
                <rect x={x + bw * 0.15} y={H - hs} width={bw * 0.7} height={hs} fill="url(#hatchW)" rx={4} pointerEvents="none" />
                <line x1={x + bw * 0.08} x2={x + bw * 0.92} y1={H - hr} y2={H - hr} className="rec-line" />
                <text x={x + bw / 2} y={H + 14} textAnchor="middle" className="axis">{fmtDow(r.date).slice(0, 2)}</text>
                <text x={x + bw / 2} y={H + 26} textAnchor="middle" className="axis">{r.date.slice(8)}</text>
              </g>
            );
          })}
        </svg>
        <div className="legend"><span className="lg sched" /> Scheduled shifts <span className="lg short" /> Below recommendation <span className="lg rec" /> Recommended</div>
      </Card>

      <Card title="Recommendations">
        <table className="tbl">
          <thead><tr><th>Date</th><th>{dept.demandDriver}</th><th>Recommended</th><th>Scheduled</th><th>Gap</th><th>Status</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => {
              const dcs = decision(r.date);
              return (
                <Fragment key={r.date}>
                  <tr>
                    <td>{fmtDow(r.date)} {fmtShort(r.date)}</td>
                    <td>{r.demand}</td>
                    <td>{r.recommended}</td>
                    <td>{r.filled}/{r.scheduled}</td>
                    <td className={r.gap > 0 ? 'err-text' : r.gap < 0 ? 'muted' : ''}>{r.gap > 0 ? `+${r.gap}` : r.gap}</td>
                    <td>{dcs ? <Badge tone={dcs.status === 'approved' ? 'green' : 'gray'}>{dcs.status}</Badge> : r.gap !== 0 ? <Badge tone="amber">needs review</Badge> : <Badge>balanced</Badge>}</td>
                    <td className="nowrap">
                      <button className="link" onClick={() => setOpen(open === r.date ? null : r.date)}>Why?</button>
                      {can('forecast.approve') && !dcs && r.gap !== 0 && <> <button className="btn tiny primary" onClick={() => approve(r)}>Approve</button> <button className="btn tiny ghost" onClick={() => dismiss(r)}>Dismiss</button></>}
                    </td>
                  </tr>
                  {open === r.date && <tr><td colSpan={7}><ul className="reasons">{r.reasons.map((x, i) => <li key={i}>{x}</li>)}</ul>{r.gap < 0 && <p className="muted small">Over-staffed by {-r.gap}: consider voluntary time off or redeploying to the float pool.</p>}</td></tr>}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
