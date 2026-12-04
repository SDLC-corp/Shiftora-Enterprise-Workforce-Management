import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { useDepts, go } from '../lib/hooks';
import { Badge, Card, Field, Kpi, Modal, Avatar } from '../components/ui';
import {
  computePay, coverage, deptOfShift, empById, expiringCredentials, forecast, hoursInWeek, laborCostWeek, otThresholdWeekly,
  posById, primaryDeptId, timesheetExceptions, toLocalDate,
} from '../lib/engine';
import { addDays, fmtDow, fmtShort, relTime, round1, shiftEnd, shiftStart, today, weekDays, weekStartOf } from '../lib/dates';
import { notify } from '../lib/actions';
import type { State, Config, Department } from '../types';

// ───────── Data for the hero widgets ─────────
function pipeline(s: State, depts: Department[], ws: string) {
  const ids = new Set(depts.map((d) => d.id));
  const days = weekDays(ws);
  const shifts = s.shifts.filter((x) => x.date >= ws && x.date < addDays(ws, 7) && ids.has(posById(s, x.positionId).departmentId));
  const required = depts.reduce((a, d) => a + days.reduce((b, day) => b + forecast(s, d, day).recommended, 0), 0);
  const filled = shifts.filter((x) => x.employeeId);
  const worked = filled.filter((x) => s.punches.some((p) => p.shiftId === x.id));
  const approved = worked.filter((x) => s.timesheets.find((t) => t.key === `${x.employeeId}|${ws}`)?.supervisor);
  return [
    { key: 'required', label: 'Required by forecast', value: Math.max(required, shifts.length), route: 'forecast' },
    { key: 'scheduled', label: 'Shifts scheduled', value: shifts.length, route: 'schedule' },
    { key: 'filled', label: 'Shifts filled', value: filled.length, route: 'openShifts' },
    { key: 'worked', label: 'Worked so far', value: worked.length, route: 'time' },
    { key: 'approved', label: 'Timesheets approved', value: approved.length, route: 'time' },
  ];
}

function answer(q: string, s: State, cfg: Config, depts: Department[], ws: string, money: (n: number) => string) {
  const t = q.toLowerCase();
  const ids = new Set(depts.map((d) => d.id));
  const staff = s.employees.filter((e) => e.assignments.length && ids.has(primaryDeptId(s, e)));
  if (/overtime|\bot\b/.test(t)) {
    const rows = staff.map((e) => ({ e, h: hoursInWeek(s, e.id, ws), thr: otThresholdWeekly(cfg, primaryDeptId(s, e)) })).filter((r) => r.h > r.thr).sort((a, b) => b.h - a.h);
    return { text: rows.length ? `${rows.length} people are scheduled past their overtime threshold this week. The highest is ${rows[0].e.name} at ${round1(rows[0].h)} h against ${rows[0].thr} h.` : 'No one is scheduled past their overtime threshold this week.', items: rows.slice(0, 5).map((r) => `${r.e.name}: ${round1(r.h)} h / ${r.thr} h`), route: 'laborCost' };
  }
  if (/open|vacan|unfilled|fill/.test(t)) {
    const open = s.shifts.filter((x) => !x.employeeId && x.date >= today() && ids.has(posById(s, x.positionId).departmentId));
    return { text: `${open.length} open shifts from today onward. ${open.reduce((a, x) => a + x.bids.length, 0)} bids received so far.`, items: open.slice(0, 5).map((x) => `${fmtShort(x.date)} ${x.start} · ${posById(s, x.positionId).name} · ${x.openReason ?? 'Vacancy'}`), route: 'openShifts' };
  }
  if (/cover|short|understaff|minimum/.test(t)) {
    const out: string[] = [];
    for (let i = 0; i < 7; i++) for (const d of depts) { const c = coverage(s, d.id, addDays(today(), i)); if (!c.ok) out.push(`${fmtShort(addDays(today(), i))} · ${d.name}: day ${c.day}/${c.minDay}, night ${c.night}/${c.minNight}`); }
    return { text: out.length ? `${out.length} department-days fall below minimum staffing in the next 7 days.` : 'Every department meets minimum staffing for the next 7 days.', items: out.slice(0, 5), route: 'schedule' };
  }
  if (/cred|licen|cert|expir/.test(t)) {
    const c = expiringCredentials(s, 30).filter((x) => staff.includes(x.emp));
    return { text: `${c.length} credentials are expired or expire within 30 days. Expired ones block shift assignment.`, items: c.slice(0, 5).map((x) => `${x.emp.name}: ${x.name} ${x.days < 0 ? 'expired' : `in ${x.days} d`}`), route: 'people' };
  }
  if (/cost|budget|spend|labor|labour/.test(t)) {
    const lc = laborCostWeek(s, cfg, ws);
    const items = depts.map((d) => `${d.name}: ${money(lc.byDept[d.id].cost)} of ${money(d.budgetWeekly)}`);
    const total = depts.reduce((a, d) => a + lc.byDept[d.id].cost, 0);
    const budget = depts.reduce((a, d) => a + d.budgetWeekly, 0);
    return { text: `Scheduled labor cost is ${money(total)}, ${Math.round((total / budget) * 100)}% of this week's budget.`, items, route: 'laborCost' };
  }
  if (/leave|pto|vacation|sick/.test(t)) {
    const p = s.leaves.filter((l) => l.status === 'pending');
    return { text: `${p.length} leave requests are waiting for a decision.`, items: p.slice(0, 5).map((l) => `${empById(s, l.employeeId)?.name}: ${l.type} ${l.start} → ${l.end}`), route: 'leave' };
  }
  return { text: 'Try asking about overtime, open shifts, coverage, credentials, labor cost or leave.', items: [], route: '' };
}

// ───────── Component ─────────
export default function Dashboard() {
  const { s, cfg, me, money, act, toast, can } = useStore();
  const depts = useDepts();
  const deptIds = new Set(depts.map((d) => d.id));
  const T = today();
  const [ws, setWs] = useState(weekStartOf(T));
  const now = new Date();
  const [broadcast, setBroadcast] = useState(false);
  const [sel, setSel] = useState(2);
  const [q, setQ] = useState('');
  const [ans, setAns] = useState<ReturnType<typeof answer> | null>(null);
  const [askOpen, setAskOpen] = useState(true);

  const data = useMemo(() => {
    const shifts = s.shifts.filter((sh) => deptIds.has(posById(s, sh.positionId).departmentId));
    const open7 = shifts.filter((sh) => !sh.employeeId && sh.date >= T && sh.date < addDays(T, 7));
    const onDuty = shifts.filter((sh) => sh.employeeId && shiftStart(sh) <= now && shiftEnd(sh) > now);
    const staff = s.employees.filter((e) => e.assignments.some((a) => deptIds.has(posById(s, a.positionId).departmentId)) && e.status !== 'Terminated');
    const staffIds = new Set(staff.map((e) => e.id));
    let otHours = 0;
    let exceptions = 0;
    const nearOT: { name: string; hours: number; thr: number; id: string }[] = [];
    for (const e of staff) {
      const p = computePay(s, cfg, e.id, ws, 'scheduled');
      otHours += p.ot + p.dt;
      const thr = otThresholdWeekly(cfg, primaryDeptId(s, e));
      const h = hoursInWeek(s, e.id, ws);
      if (h > thr - 8) nearOT.push({ name: e.name, hours: h, thr, id: e.id });
      exceptions += timesheetExceptions(s, cfg, e.id, ws).length;
    }
    const cost = laborCostWeek(s, cfg, ws);
    const agg = depts.reduce((a, d) => {
      const c = cost.byDept[d.id];
      return { cost: a.cost + c.cost, reg: a.reg + c.reg, ot: a.ot + c.ot + c.dt, prem: a.prem + c.prem, open: a.open + c.openCost };
    }, { cost: 0, reg: 0, ot: 0, prem: 0, open: 0 });
    const budget = depts.reduce((a, d) => a + d.budgetWeekly, 0);
    const prevCost = laborCostWeek(s, cfg, addDays(ws, -7));
    const prevSpend = depts.reduce((a, d) => a + prevCost.byDept[d.id].cost, 0);
    const creds = expiringCredentials(s, 30).filter((c) => staffIds.has(c.emp.id));
    const covToday = depts.map((d) => ({ d, c: coverage(s, d.id, T) }));
    const under: { dept: string; date: string; msg: string }[] = [];
    for (let i = 0; i < 7; i++) {
      const date = addDays(T, i);
      for (const d of depts) {
        const c = coverage(s, d.id, date);
        if (!c.ok) under.push({ dept: d.name, date, msg: `Day ${c.day}/${c.minDay} · Night ${c.night}/${c.minNight}` });
      }
    }
    // Fill-rate trend: 14 days centred on today
    const trend = Array.from({ length: 14 }, (_, i) => {
      const date = addDays(T, i - 7);
      const ds = shifts.filter((x) => x.date === date);
      return { date, pct: ds.length ? Math.round((ds.filter((x) => x.employeeId).length / ds.length) * 100) : 100 };
    });
    // Punch activity: dots per weekday this week vs last week
    const punchDays = weekDays(ws).map((d) => s.punches.filter((p) => staffIds.has(p.employeeId) && toLocalDate(p.in) === d).length);
    const prevPunches = s.punches.filter((p) => staffIds.has(p.employeeId) && toLocalDate(p.in) >= addDays(ws, -7) && toLocalDate(p.in) < ws).length;
    // On-time rate (insight)
    const past = shifts.filter((x) => x.employeeId && x.date >= ws && shiftStart(x) < now);
    const onTime = past.filter((x) => { const p = s.punches.find((y) => y.shiftId === x.id); return p && (new Date(p.in).getTime() - shiftStart(x).getTime()) / 60000 <= cfg.pay.graceMinutes; }).length;
    return { shifts, open7, onDuty, clockedIn: s.punches.filter((p) => !p.out && staffIds.has(p.employeeId)), otHours, exceptions, nearOT, cost, agg, budget, prevSpend, creds, covToday, under, trend, punchDays, prevPunches, onTimePct: past.length ? Math.round((onTime / past.length) * 100) : 100, pastCount: past.length };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, cfg, ws, depts.map((d) => d.id).join()]);

  const pipe = useMemo(() => pipeline(s, depts, ws), [s, depts, ws]);
  const pendingApprovals = s.approvals.filter((a) => a.status === 'pending' && (!a.departmentId || deptIds.has(a.departmentId))).length;
  const covOk = data.covToday.filter((x) => x.c.ok).length;
  const hour = now.getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  const sendReminders = () => {
    act('Credential renewal reminders sent', (d) => {
      for (const c of data.creds) notify(d, [c.emp.id], 'cred', { cred: c.name, date: c.expires, days: c.days }, 'credential');
    }, { category: 'Compliance', detail: `${data.creds.length} reminders` });
    toast(`${data.creds.length} renewal reminders sent (in-app, push, email)`);
  };
  const ask = (text: string) => { setQ(text); setAns(answer(text, s, cfg, depts, ws, money)); };

  const max = Math.max(...pipe.map((p) => p.value), 1);
  const yTicks = [1, 0.75, 0.5, 0.25].map((f) => Math.round(max * f));
  const punchTotal = data.punchDays.reduce((a, b) => a + b, 0);
  const peak = data.punchDays.indexOf(Math.max(...data.punchDays));
  const dotUnit = Math.max(1, Math.ceil(Math.max(...data.punchDays) / 6));
  const trendMin = data.trend.reduce((m, x, i) => (x.pct < data.trend[m].pct ? i : m), 0);
  const costShares = [
    { label: 'Regular hours', value: data.agg.reg, cls: 'green' },
    { label: 'Overtime & double time', value: data.agg.ot, cls: 'blue' },
    { label: 'Differentials & premiums', value: data.agg.prem, cls: 'pink' },
  ];
  const fmtK = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

  return (
    <div className="dash">
      <div className="page-head">
        <div className="title-row">
          <h1 className="hero-title">{greet}, {me.name.split(' ')[0]}</h1>
          <button className="round-btn" title="Copy link to this view" onClick={() => { navigator.clipboard?.writeText(window.location.href); toast('Link copied'); }}>
            <svg viewBox="0 0 24 24" width="16" height="16"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
        </div>
        <div className="page-actions">
          <div className="range-pill">
            <button className="seg" onClick={() => setWs(addDays(ws, -7))} aria-label="Previous week">‹</button>
            <span className="seg main">▣ {fmtShort(ws)} – {fmtShort(addDays(ws, 6))}</span>
            <span className="seg muted">vs</span>
            <span className="seg">{fmtShort(addDays(ws, -7))} – {fmtShort(addDays(ws, -1))}</span>
            <button className="seg" onClick={() => setWs(addDays(ws, 7))} aria-label="Next week">›</button>
          </div>
          {can('schedule.edit') && <button className="btn danger" onClick={() => setBroadcast(true)}>Emergency call-out</button>}
        </div>
      </div>

      <div className="hero-grid">
        <Card title="Staffing pipeline" actions={<button className="round-btn" title="Open schedule" onClick={() => go('schedule')}>⋯</button>} className="pipeline-card">
          <div className="funnel">
            <div className="funnel-y">{yTicks.map((y) => <span key={y} style={{ bottom: `${(y / max) * 72}%` }}>{fmtK(y)}</span>)}</div>
            <div className="funnel-cols">
              {pipe.map((p, i) => {
                const h = (p.value / max) * 100;
                const next = pipe[i + 1] ? (pipe[i + 1].value / max) * 100 : h;
                const prev = pipe[i - 1];
                const conv = prev && prev.value ? Math.round((p.value / prev.value) * 100) : 100;
                return (
                  <button key={p.key} className={`fcol ${sel === i ? 'sel' : ''}`} onMouseEnter={() => setSel(i)} onFocus={() => setSel(i)} onClick={() => go(p.route)}>
                    <span className="fhead"><span className="flabel">{p.label}</span><span className="fval">{p.value}</span></span>
                    <span className="fbar" style={{ height: `${h * 0.72}%` }}><span className="fcap" /></span>
                    {i < pipe.length - 1 && <span className="fslope" style={{ height: `${h * 0.72}%`, clipPath: `polygon(0 0, 100% ${100 - (next / Math.max(h, 0.01)) * 100}%, 100% 100%, 0 100%)` }} />}
                    {sel === i && i > 0 && (
                      <span className="ftip"><b>{p.value}</b> shifts <i>|</i> Conversion: <b>{conv}%</b> <i>|</i> Drop-off: <b>{conv - 100}%</b></span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
          <div className={`ask ${askOpen ? '' : 'collapsed'}`}>
            <button className="ask-head" onClick={() => setAskOpen(!askOpen)}>
              <span className="spark">✦</span> Ask Shiftora about this week <span className="spacer" /> <span className="chev">{askOpen ? '⌃' : '⌄'}</span>
            </button>
            {askOpen && (
              <>
                <form className="ask-input" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. who is heading into overtime?" aria-label="Ask a question" />
                  <button className="btn tiny primary" type="submit" disabled={!q.trim()}>Ask</button>
                </form>
                <div className="ask-chips">
                  {['/overtime', '/open shifts', '/coverage', '/credentials', '/labor cost', '/leave'].map((c) => <button key={c} className="token" onClick={() => ask(c)}>{c}</button>)}
                </div>
                {ans && (
                  <div className="ask-answer">
                    <p>{ans.text}</p>
                    {ans.items.length > 0 && <ul>{ans.items.map((x, i) => <li key={i}>{x}</li>)}</ul>}
                    {ans.route && <button className="link" onClick={() => go(ans.route)}>Open details →</button>}
                  </div>
                )}
              </>
            )}
          </div>
        </Card>

        <Card title="Labor cost" actions={<button className="round-btn" title="Open labor cost" onClick={() => go('laborCost')}>⋯</button>} className="cost-card">
          <div className="big-num">{money(data.agg.cost)}</div>
          <div className="muted small">{data.agg.cost > data.budget ? 'Over' : 'Within'} budget of {money(data.budget)} · {data.prevSpend ? `${data.agg.cost >= data.prevSpend ? '+' : ''}${Math.round(((data.agg.cost - data.prevSpend) / data.prevSpend) * 100)}% vs last week` : ''}</div>
          <div className="divider" />
          {costShares.map((c) => (
            <div key={c.label} className="share">
              <div className="row between"><span>{c.label}</span><span className="muted small">{money(c.value)}</span></div>
              <div className={`stripe-bar ${c.cls}`}><span style={{ width: `${data.agg.cost ? Math.max(2, (c.value / data.agg.cost) * 100) : 0}%` }} /></div>
            </div>
          ))}
          <div className="share">
            <div className="row between"><span>Open-shift exposure</span><span className="muted small">{money(data.agg.open)}</span></div>
            <div className="stripe-bar amber"><span style={{ width: `${data.agg.cost ? Math.min(100, Math.max(2, (data.agg.open / data.agg.cost) * 100)) : 0}%` }} /></div>
          </div>
        </Card>
      </div>

      <div className="mini-grid">
        <Card title="Fill rate" actions={<button className="round-btn" onClick={() => go('openShifts')} title="Open shifts">⋯</button>}>
          <StepChart points={data.trend.map((x) => x.pct)} labels={data.trend.map((x) => x.date)} mark={trendMin} />
        </Card>
        <Card title="Clock-ins" actions={<button className="round-btn" onClick={() => go('time')} title="Time & attendance">⋯</button>}>
          <div className="dots-wrap">
            <div className="big-num">{punchTotal}</div>
            <div className="dots">
              <span className="peak-pill">Peak: <b>{fmtDow(weekDays(ws)[peak])}</b></span>
              {data.punchDays.map((n, i) => (
                <div key={i} className={`dot-col ${i === peak ? 'peak' : ''}`} title={`${fmtDow(weekDays(ws)[i])}: ${n} punches`}>
                  {Array.from({ length: 6 }, (_, k) => <span key={k} className={k < Math.ceil(n / dotUnit) ? 'on' : ''} />)}
                </div>
              ))}
            </div>
            <div className="vs"><span className="muted small">vs last week</span><b>{punchTotal - data.prevPunches >= 0 ? '+' : ''}{punchTotal - data.prevPunches}</b></div>
          </div>
        </Card>
        <div className="insight-card" onClick={() => go('time')} role="button">
          <span className="glass-chip">◌ Insight</span>
          <div className="insight-num">{data.onTimePct}%</div>
          <div className="insight-sub">of {data.pastCount} shifts worked this week started on time (within the {cfg.pay.graceMinutes}-minute grace period)</div>
        </div>
      </div>

      <div className="kpis">
        <Kpi label="Coverage today" value={`${covOk}/${depts.length}`} sub="departments at minimum staffing" tone={covOk < depts.length ? 'red' : 'green'} onClick={() => go('schedule')} />
        <Kpi label="Open shifts (7 days)" value={data.open7.length} sub={`${data.open7.filter((x) => x.status === 'offered').length} offered · ${data.open7.reduce((a, x) => a + x.bids.length, 0)} bids`} tone={data.open7.length ? 'amber' : 'green'} onClick={() => go('openShifts')} />
        <Kpi label="On duty now" value={data.onDuty.length} sub={`${data.clockedIn.length} clocked in`} onClick={() => go('time')} />
        <Kpi label="Pending approvals" value={pendingApprovals} sub="leave · swaps · overtime · overrides" tone={pendingApprovals ? 'amber' : undefined} onClick={() => go('approvals')} />
        <Kpi label="Projected overtime" value={`${round1(data.otHours)} h`} sub={`${data.nearOT.length} staff near threshold`} tone={data.otHours > 40 ? 'red' : data.otHours > 0 ? 'amber' : 'green'} onClick={() => go('laborCost')} />
        <Kpi label="Timesheet exceptions" value={data.exceptions} sub="this week" tone={data.exceptions ? 'amber' : 'green'} onClick={() => go('time')} />
        <Kpi label="Credentials expiring" value={data.creds.length} sub="within 30 days, incl. expired" tone={data.creds.some((c) => c.days < 0) ? 'red' : data.creds.length ? 'amber' : 'green'} onClick={() => go('people')} />
        <Kpi label="Scheduled hours" value={round1(data.shifts.filter((x) => x.employeeId && x.date >= ws && x.date < addDays(ws, 7)).reduce((a, x) => a + (shiftEnd(x).getTime() - shiftStart(x).getTime()) / 3600000, 0))} sub="this week" onClick={() => go('analytics')} />
      </div>

      <div className="grid-dash">
        <Card title="Department status" className="span2">
          <div className="dept-board">
            {data.covToday.map(({ d, c }) => {
              const on = data.onDuty.filter((sh) => deptOfShift(s, sh).id === d.id);
              const open = data.open7.filter((sh) => deptOfShift(s, sh).id === d.id).length;
              return (
                <button key={d.id} className={`dept-tile ${c.ok ? '' : 'bad'}`} onClick={() => go(`schedule?dept=${d.id}`)}>
                  <div className="row between"><b>{d.name}</b><Badge tone={c.ok ? 'green' : 'red'}>{c.ok ? 'Staffed' : 'Short'}</Badge></div>
                  <div className="muted small">{d.division} · {s.entities.find((e) => e.id === d.entityId)?.name}</div>
                  <div className="cov-row">
                    <span>Day <b>{c.day}</b>/{c.minDay}</span>
                    <span>Night <b>{c.night}</b>/{c.minNight}</span>
                    <span>Open (7d) <b>{open}</b></span>
                  </div>
                  <div className="on-duty">
                    {on.slice(0, 6).map((sh) => (
                      <span key={sh.id} className="duty-chip" title={`${posById(s, sh.positionId).name} ${sh.start}–${sh.end}`}>
                        <Avatar name={empById(s, sh.employeeId)!.name} size={20} /> {empById(s, sh.employeeId)!.name.split(' ')[0]}
                        <span className="muted"> {posById(s, sh.positionId).name}</span>
                      </span>
                    ))}
                    {on.length === 0 && <span className="muted small">No one on duty right now</span>}
                  </div>
                </button>
              );
            })}
          </div>
        </Card>

        <Card title="Predictive alerts">
          <ul className="alerts">
            {data.under.slice(0, 5).map((u, i) => (
              <li key={'u' + i} className="red" onClick={() => go('schedule')}><b>Understaffed</b> {u.dept} · {fmtShort(u.date)} · {u.msg}</li>
            ))}
            {data.nearOT.sort((a, b) => b.hours - a.hours).slice(0, 5).map((n) => (
              <li key={n.id} className={n.hours > n.thr ? 'red' : 'amber'}><b>{n.hours > n.thr ? 'In overtime' : 'Approaching OT'}</b> {n.name} · {round1(n.hours)} h scheduled / {n.thr} h threshold</li>
            ))}
            {Object.entries(data.cost.byDept).filter(([id]) => deptIds.has(id)).map(([id, c]) => {
              const d = s.departments.find((x) => x.id === id)!;
              return c.cost + c.openCost > d.budgetWeekly ? <li key={id} className="amber"><b>Budget</b> {d.name} projected {money(c.cost + c.openCost)} vs {money(d.budgetWeekly)}</li> : null;
            })}
            {data.creds.slice(0, 4).map((c, i) => (
              <li key={'c' + i} className={c.days < 0 ? 'red' : 'amber'}><b>{c.days < 0 ? 'Expired' : 'Expiring'}</b> {c.emp.name} · {c.name} {c.days < 0 ? `${-c.days} days ago` : `in ${c.days} days`}</li>
            ))}
          </ul>
          {data.creds.length > 0 && <button className="btn small" onClick={sendReminders}>Send {data.creds.length} renewal reminders</button>}
        </Card>

        <Card title="Recent activity" actions={can('admin') && <a href="#/admin" className="link">Full audit log →</a>}>
          <ul className="feed">
            {s.audit.slice(0, 8).map((a) => (
              <li key={a.id}>
                <Avatar name={empById(s, a.actorId)?.name ?? 'System'} size={24} />
                <div><b>{empById(s, a.actorId)?.name ?? 'System'}</b> {a.action.toLowerCase()}{a.detail && <span className="muted"> · {a.detail}</span>}<div className="muted small">{relTime(a.at)}</div></div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      {broadcast && <Broadcast onClose={() => setBroadcast(false)} />}
    </div>
  );
}

function StepChart({ points, labels, mark }: { points: number[]; labels: string[]; mark: number }) {
  const W = 300;
  const H = 120;
  const min = Math.min(60, ...points);
  const y = (v: number) => H - ((v - min) / (100 - min || 1)) * (H - 22) - 4;
  const bw = W / points.length;
  let d = `M0 ${y(points[0])}`;
  points.forEach((p, i) => { d += ` H${i * bw} V${y(p)} H${(i + 1) * bw}`; });
  const area = `${d} V${H} H0 Z`;
  const todayIdx = labels.indexOf(today());
  return (
    <svg viewBox={`0 0 ${W} ${H + 16}`} className="step-chart" role="img" aria-label="Daily fill rate">
      <defs>
        <pattern id="vstripes" width="5" height="5" patternUnits="userSpaceOnUse"><rect width="2" height="5" fill="#f9a8c9" opacity=".55" /></pattern>
      </defs>
      <path d={area} fill="url(#vstripes)" />
      <path d={d} fill="none" stroke="#ec3a83" strokeWidth="2.4" strokeLinejoin="round" />
      {todayIdx >= 0 && <line x1={todayIdx * bw} x2={todayIdx * bw} y1={0} y2={H} stroke="#9aa3b2" strokeDasharray="3 3" />}
      <circle cx={mark * bw + bw / 2} cy={y(points[mark])} r="4" fill="#ec3a83" stroke="#fff" strokeWidth="2" />
      <g transform={`translate(${Math.min(W - 44, Math.max(0, mark * bw + bw / 2 - 22))}, ${Math.max(0, y(points[mark]) - 28)})`}>
        <rect width="44" height="20" rx="10" fill="#fff" stroke="#e4e7ec" />
        <text x="22" y="14" textAnchor="middle" fontSize="11" fontWeight="600" fill="#111">{points[mark]}%</text>
      </g>
      <text x="0" y={H + 13} fontSize="10" fill="#98a1ae">{fmtShort(labels[0])}</text>
      <text x={W} y={H + 13} fontSize="10" fill="#98a1ae" textAnchor="end">{fmtShort(labels[labels.length - 1])}</text>
    </svg>
  );
}

function Broadcast({ onClose }: { onClose: () => void }) {
  const { s, act, toast } = useStore();
  const depts = useDepts();
  const [dept, setDept] = useState(depts[0]?.id ?? '');
  const [msg, setMsg] = useState('All available staff: report for emergency coverage. Reply YES to confirm.');
  const recipients = s.employees.filter((e) => e.status === 'Active' && e.assignments.some((a) => posById(s, a.positionId).departmentId === dept));
  return (
    <Modal title="Emergency call-out broadcast" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn danger" onClick={() => {
      act('Emergency call-out broadcast', (d) => notify(d, recipients.map((r) => r.id), 'emergency', { dept: s.departments.find((x) => x.id === dept)!.name, msg }, 'emergency', ['sms', 'push']), { category: 'Notifications', detail: `${recipients.length} recipients` });
      toast(`Broadcast sent to ${recipients.length} staff via SMS + push`, 'warn');
      onClose();
    }}>Send to {recipients.length} staff</button></>}>
      <Field label="Department"><select value={dept} onChange={(e) => setDept(e.target.value)}>{depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
      <Field label="Message"><textarea rows={3} value={msg} onChange={(e) => setMsg(e.target.value)} /></Field>
      <p className="muted small">Sent over SMS and push regardless of individual preferences, in each recipient's language where templates exist.</p>
    </Modal>
  );
}
