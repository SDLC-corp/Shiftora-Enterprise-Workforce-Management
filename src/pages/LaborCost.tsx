import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { useDepts } from '../lib/hooks';
import { Badge, Bar, Card, Field, Kpi, PageHead } from '../components/ui';
import { computePay, hoursInWeek, laborCostWeek, otThresholdWeekly, primaryAssignment, primaryDeptId, posById, deptById } from '../lib/engine';
import { addDays, fmtShort, round1, round2, today, weekStartOf } from '../lib/dates';

export default function LaborCost() {
  const { s, cfg, money } = useStore();
  const depts = useDepts();
  const [ws, setWs] = useState(weekStartOf(today()));
  const cost = useMemo(() => laborCostWeek(s, cfg, ws), [s, cfg, ws]);
  const tot = depts.reduce((a, d) => {
    const c = cost.byDept[d.id];
    return { cost: a.cost + c.cost, ot: a.ot + c.ot + c.dt, prem: a.prem + c.prem, open: a.open + c.openCost, budget: a.budget + d.budgetWeekly };
  }, { cost: 0, ot: 0, prem: 0, open: 0, budget: 0 });

  return (
    <div>
      <PageHead
        title="Labor cost & overtime"
        sub="Shifts are priced with pay rates, overtime, differentials, premiums and grant allocations while you schedule."
        actions={<div className="btn-group"><button className="btn" onClick={() => setWs(addDays(ws, -7))}>‹</button><button className="btn" onClick={() => setWs(weekStartOf(today()))}>Week of {fmtShort(ws)}</button><button className="btn" onClick={() => setWs(addDays(ws, 7))}>›</button></div>}
      />
      <div className="kpis">
        <Kpi label="Scheduled labor cost" value={money(tot.cost)} sub={`budget ${money(tot.budget)}`} tone={tot.cost > tot.budget ? 'red' : 'green'} />
        <Kpi label="Overtime & double time" value={money(tot.ot)} sub={`${tot.cost ? Math.round((tot.ot / tot.cost) * 100) : 0}% of labor cost`} tone={tot.ot > tot.cost * 0.08 ? 'amber' : undefined} />
        <Kpi label="Differentials & premiums" value={money(tot.prem)} sub="night · weekend · holiday · charge" />
        <Kpi label="Open-shift exposure" value={money(tot.open)} sub="estimated at average position rate" tone={tot.open ? 'amber' : undefined} />
        <Kpi label="Projected total" value={money(tot.cost + tot.open)} sub={`${tot.cost + tot.open > tot.budget ? 'over' : 'under'} budget by ${money(Math.abs(tot.budget - tot.cost - tot.open))}`} tone={tot.cost + tot.open > tot.budget ? 'red' : 'green'} />
      </div>

      <Card title="Cost by department">
        <table className="tbl">
          <thead><tr><th>Department</th><th>Hours</th><th>Regular</th><th>OT 1.5x</th><th>DT 2x</th><th>Diffs & premiums</th><th>Total</th><th>Open exposure</th><th>Budget</th><th style={{ width: 160 }}>Utilization</th></tr></thead>
          <tbody>
            {depts.map((d) => {
              const c = cost.byDept[d.id];
              const proj = c.cost + c.openCost;
              return (
                <tr key={d.id}>
                  <td><b>{d.name}</b><div className="muted small">{d.costCenter} · GL {d.glAccount}</div></td>
                  <td>{round1(c.hours)}</td><td>{money(c.reg)}</td><td className={c.ot ? 'amber-text' : ''}>{money(c.ot)}</td><td className={c.dt ? 'err-text' : ''}>{money(c.dt)}</td>
                  <td>{money(c.prem)}</td><td><b>{money(c.cost)}</b></td><td>{money(c.openCost)}</td><td>{money(d.budgetWeekly)}</td>
                  <td><Bar value={proj} max={d.budgetWeekly} tone={proj > d.budgetWeekly ? 'red' : proj > d.budgetWeekly * 0.9 ? 'amber' : ''} /><span className="small">{Math.round((proj / d.budgetWeekly) * 100)}%</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      <div className="grid2">
        <Card title="Grant allocations">
          <table className="tbl">
            <thead><tr><th>Grant</th><th>Code / GL</th><th>This week</th><th>Award</th><th>Run-rate (52 wk)</th></tr></thead>
            <tbody>
              {s.grants.filter((g) => g.departmentIds.some((id) => depts.some((d) => d.id === id))).map((g) => {
                const wk = cost.byGrant[g.id] ?? 0;
                const run = wk * 52;
                return (
                  <tr key={g.id}>
                    <td><b>{g.name}</b><div className="muted small">{g.departmentIds.map((id) => deptById(s, id).name).join(', ')}</div></td>
                    <td className="small">{g.code}<br />{g.glAccount}</td>
                    <td>{money(wk)}</td><td>{money(g.budget)}</td>
                    <td><Bar value={run} max={g.budget} tone={run > g.budget ? 'red' : ''} /><span className="small">{run > g.budget ? <Badge tone="red">exceeds award</Badge> : `${Math.round((run / g.budget) * 100)}%`}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="muted small">Shifts tagged to a grant post their cost to the grant's GL account in the payroll export.</p>
        </Card>
        <OTCalculator />
      </div>

      <OTEqualization ws={ws} />
    </div>
  );
}

function OTCalculator() {
  const { cfg, money } = useStore();
  const [rate, setRate] = useState(48);
  const [hours, setHours] = useState([12, 12, 12, 0, 14, 0, 0]);
  const calc = useMemo(() => {
    let weekReg = 0;
    let reg = 0;
    let ot = 0;
    let dt = 0;
    for (const h of hours) {
      let r = h;
      let o = 0;
      let d = 0;
      if (cfg.pay.dailyOT != null) {
        d = cfg.pay.dailyDT != null ? Math.max(0, h - cfg.pay.dailyDT) : 0;
        o = Math.max(0, h - cfg.pay.dailyOT) - d;
        r = h - o - d;
      }
      const room = Math.max(0, cfg.pay.weeklyOT - weekReg);
      if (r > room) { o += r - room; r = room; }
      weekReg += r;
      reg += r; ot += o; dt += d;
    }
    return { reg, ot, dt, pay: round2(reg * rate + ot * rate * cfg.pay.otMultiplier + dt * rate * cfg.pay.dtMultiplier) };
  }, [hours, rate, cfg]);
  return (
    <Card title="Week overtime calculator">
      <p className="muted small">Uses the live pay rules: daily OT after {cfg.pay.dailyOT ?? '—'} h, DT after {cfg.pay.dailyDT ?? '—'} h, weekly OT after {cfg.pay.weeklyOT} h.</p>
      <div className="row gap wrap">
        <Field label="Rate $/h"><input type="number" value={rate} onChange={(e) => setRate(Number(e.target.value))} style={{ width: 80 }} /></Field>
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => (
          <Field key={d} label={d}><input type="number" min={0} max={24} value={hours[i]} style={{ width: 56 }} onChange={(e) => { const h = [...hours]; h[i] = Number(e.target.value); setHours(h); }} /></Field>
        ))}
      </div>
      <div className="calc-out">
        <div><span>Regular</span><b>{round1(calc.reg)} h</b><small>{money(calc.reg * rate, 2)}</small></div>
        <div className="amber"><span>OT {cfg.pay.otMultiplier}x</span><b>{round1(calc.ot)} h</b><small>{money(calc.ot * rate * cfg.pay.otMultiplier, 2)}</small></div>
        <div className="red"><span>DT {cfg.pay.dtMultiplier}x</span><b>{round1(calc.dt)} h</b><small>{money(calc.dt * rate * cfg.pay.dtMultiplier, 2)}</small></div>
        <div><span>Gross</span><b>{money(calc.pay, 2)}</b><small>{round1(calc.reg + calc.ot + calc.dt)} h</small></div>
      </div>
    </Card>
  );
}

function OTEqualization({ ws }: { ws: string }) {
  const { s, cfg } = useStore();
  const depts = useDepts();
  const ids = new Set(depts.map((d) => d.id));
  const rows = s.employees
    .filter((e) => e.assignments.length && ids.has(primaryDeptId(s, e)) && e.status === 'Active')
    .map((e) => {
      const weeks = [-3, -2, -1, 0].map((w) => computePay(s, cfg, e.id, addDays(ws, w * 7), w < 0 ? 'actual' : 'scheduled'));
      const thr = otThresholdWeekly(cfg, primaryDeptId(s, e));
      const h = hoursInWeek(s, e.id, ws);
      return { e, ot4: weeks.reduce((a, p) => a + p.ot + p.dt, 0), cur: weeks[3].ot + weeks[3].dt, h, thr, pos: posById(s, primaryAssignment(e)!.positionId).name };
    })
    .sort((a, b) => a.pos.localeCompare(b.pos) || a.ot4 - b.ot4);
  const maxOT = Math.max(1, ...rows.map((r) => r.ot4));
  return (
    <Card title="Overtime equalization & predictive alerts">
      <p className="muted small">OT offers rotate to whoever has the lowest 4-week overtime in each position (CBA equalization). Alerts fire when scheduled hours pass the threshold minus 8 h.</p>
      <table className="tbl">
        <thead><tr><th>Position</th><th>Employee</th><th>OT hours (4 wks)</th><th>This week scheduled</th><th>OT this week</th><th>Alert</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.e.id}>
              <td>{(i === 0 || rows[i - 1].pos !== r.pos) ? <b>{r.pos}</b> : ''}</td>
              <td>{r.e.name}{(i === 0 || rows[i - 1].pos !== r.pos) && <Badge tone="teal">next OT offer</Badge>}</td>
              <td style={{ width: 200 }}><Bar value={r.ot4} max={maxOT} /> <span className="small">{round1(r.ot4)} h</span></td>
              <td>{round1(r.h)} / {r.thr} h</td>
              <td>{round1(r.cur)}</td>
              <td>{r.h > r.thr ? <Badge tone="red">In OT</Badge> : r.h > r.thr - 8 ? <Badge tone="amber">Approaching</Badge> : <Badge tone="green">OK</Badge>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
