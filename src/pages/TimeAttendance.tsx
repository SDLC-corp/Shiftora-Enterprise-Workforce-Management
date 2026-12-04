import { Fragment, useMemo, useState } from 'react';
import { useStore } from '../store';
import { useDepts } from '../lib/hooks';
import { Badge, Card, Field, PageHead, Tabs, Toggle, Avatar, Modal } from '../components/ui';
import {
  computePay, deptById, deptOfShift, empById, hoursInWeek, posById, primaryDeptId, punchHours, timesheetExceptions, toLocalDate,
} from '../lib/engine';
import { addDays, fmtShort, fmtTime, nowISO, round1, shiftEnd, shiftStart, today, uid, weekStartOf } from '../lib/dates';
import { audit, notify } from '../lib/actions';
import { PUNCH_METHODS, type Employee, type PunchMethod, type State } from '../types';

export default function TimeAttendance() {
  const [tab, setTab] = useState<'clock' | 'timesheets' | 'exceptions'>('timesheets');
  return (
    <div>
      <PageHead title="Time & attendance" sub="Punches from every clock type flow into timesheets. Exceptions are flagged, and timesheets pass supervisor then payroll approval before they lock for export." />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'timesheets', label: 'Timesheets' }, { id: 'exceptions', label: 'Exceptions' }, { id: 'clock', label: 'Time clock / kiosk' }]} />
      {tab === 'clock' && <ClockPanel />}
      {tab === 'timesheets' && <Timesheets />}
      {tab === 'exceptions' && <Exceptions />}
    </div>
  );
}

const ipAllowed = (ip: string, cidr: string) => {
  const [base, bits] = cidr.split('/');
  const n = Number(bits) / 8;
  return ip.split('.').slice(0, n).join('.') === base.split('.').slice(0, n).join('.');
};

/** Shared punch logic, also used by the employee portal */
export function doPunch(d: State, emp: Employee, method: PunchMethod, opts: { distanceM?: number; ip?: string; offline?: boolean; location?: string; fit?: boolean }) {
  const now = new Date();
  const open = d.punches.find((p) => p.employeeId === emp.id && !p.out);
  if (open) {
    open.out = now.toISOString();
    audit(d, emp.id, 'Clock out', 'Time', `${emp.name} via ${method}`);
    return 'out' as const;
  }
  const sh = d.shifts
    .filter((x) => x.employeeId === emp.id)
    .find((x) => Math.abs(shiftStart(x).getTime() - now.getTime()) < 3 * 3600000 || (shiftStart(x) <= now && shiftEnd(x) > now));
  const dept = sh ? deptOfShift(d, sh) : deptById(d, primaryDeptId(d, emp));
  const flags: string[] = [];
  if (method === 'Mobile GPS' && (opts.distanceM ?? 0) > dept.geofence.radiusM) flags.push(`Outside geofence (${opts.distanceM} m from ${dept.geofence.label})`);
  if (method === 'Web clock' && opts.ip && !ipAllowed(opts.ip, dept.ipAllow)) flags.push(`IP ${opts.ip} not in allow-list ${dept.ipAllow}`);
  if (opts.offline) flags.push('Captured offline, synced later');
  if (opts.fit !== undefined) {
    emp.fitness.push({ date: today(), fit: opts.fit, note: `Declared at clock-in (${method})` });
    if (!opts.fit) flags.push('Declared NOT fit for duty');
  }
  d.punches.push({ id: uid('pu'), employeeId: emp.id, shiftId: sh?.id ?? null, in: now.toISOString(), out: null, method, flags, offline: opts.offline, location: opts.location });
  audit(d, emp.id, 'Clock in', 'Time', `${emp.name} via ${method}${sh ? '' : ' (unscheduled)'}${flags.length ? ' · ' + flags.join('; ') : ''}`);
  return 'in' as const;
}

function ClockPanel() {
  const { s, act, toast } = useStore();
  const depts = useDepts();
  const ids = new Set(depts.map((d) => d.id));
  const staff = s.employees.filter((e) => e.status === 'Active' && e.assignments.some((a) => ids.has(posById(s, a.positionId).departmentId)));
  const [method, setMethod] = useState<PunchMethod>('Kiosk badge');
  const [empId, setEmpId] = useState(staff[0]?.id ?? '');
  const [badge, setBadge] = useState('');
  const [distance, setDistance] = useState(40);
  const [ip, setIp] = useState('10.20.4.17');
  const [offline, setOffline] = useState(false);
  const [fit, setFit] = useState(true);
  const [bioOk, setBioOk] = useState(true);
  const kiosk = method.startsWith('Kiosk') || method === 'Badge reader' || method === 'Time clock';
  const who = kiosk ? s.employees.find((e) => e.badge.toLowerCase() === badge.trim().toLowerCase() || e.pin === badge.trim()) : empById(s, empId);
  const isEms = who ? who.assignments.some((a) => posById(s, a.positionId).departmentId === 'd-ems') : false;
  const openPunch = who ? s.punches.find((p) => p.employeeId === who.id && !p.out) : undefined;
  const clocked = s.punches.filter((p) => !p.out && staff.some((e) => e.id === p.employeeId));

  const punch = () => {
    if (!who) { toast('Employee not recognised: check the badge, QR code or PIN', 'err'); return; }
    if (method === 'Biometric' && !bioOk) { toast('Biometric template did not match. Use a badge or PIN.', 'err'); return; }
    let res: 'in' | 'out' = 'in';
    act('Punch', (d) => { res = doPunch(d, d.employees.find((e) => e.id === who.id)!, method, { distanceM: distance, ip, offline, fit: isEms && !openPunch ? fit : undefined, location: method === 'Mobile GPS' ? `${distance} m from site` : undefined }); }, { silent: true });
    toast(`${who.name} clocked ${openPunch ? 'out' : 'in'} at ${fmtTime(new Date())} via ${method}`);
    void res;
    setBadge('');
  };

  return (
    <div className="grid2">
      <Card title="Time-punch flow">
        <Field label="Punch method">
          <div className="method-grid">
            {PUNCH_METHODS.map((m) => <button key={m} className={`method ${m === method ? 'sel' : ''}`} onClick={() => setMethod(m)}>{m}</button>)}
          </div>
        </Field>
        {kiosk ? (
          <Field label={method === 'Kiosk PIN' ? 'Enter PIN' : method === 'Kiosk QR' ? 'Scan QR (badge ID)' : 'Tap badge (badge ID)'} hint={`Try ${staff[0]?.badge} or PIN ${staff[0]?.pin}`}>
            <input autoFocus value={badge} onChange={(e) => setBadge(e.target.value)} placeholder={method === 'Kiosk PIN' ? '••••' : 'B4107'} onKeyDown={(e) => e.key === 'Enter' && punch()} />
          </Field>
        ) : (
          <Field label="Employee"><select value={empId} onChange={(e) => setEmpId(e.target.value)}>{staff.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></Field>
        )}
        {method === 'Mobile GPS' && (
          <>
            <Field label={`Distance from geofence centre: ${distance} m`}><input type="range" min={0} max={600} value={distance} onChange={(e) => setDistance(Number(e.target.value))} /></Field>
            <Toggle checked={offline} onChange={setOffline} label="No signal (capture offline & sync later)" />
          </>
        )}
        {method === 'Web clock' && <Field label="Client IP address" hint="Checked against the department's IP allow-list"><input value={ip} onChange={(e) => setIp(e.target.value)} /></Field>}
        {method === 'Biometric' && <Toggle checked={bioOk} onChange={setBioOk} label="Fingerprint template matches (optional module, consent on file)" />}
        {who && isEms && !openPunch && <Toggle checked={fit} onChange={setFit} label="I declare I am fit for duty (rested, unimpaired)" />}
        {who && (
          <div className="punch-who">
            <Avatar name={who.name} size={40} />
            <div><b>{who.name}</b><div className="muted small">{openPunch ? `Clocked in since ${fmtTime(openPunch.in)}` : 'Not clocked in'}</div></div>
          </div>
        )}
        <button className={`btn big ${openPunch ? 'danger' : 'primary'}`} onClick={punch}>{openPunch ? 'Clock out' : 'Clock in'}</button>
      </Card>
      <Card title={`Currently clocked in (${clocked.length})`}>
        <table className="tbl">
          <thead><tr><th>Employee</th><th>Since</th><th>Method</th><th>Flags</th></tr></thead>
          <tbody>
            {clocked.map((p) => (
              <tr key={p.id}>
                <td>{empById(s, p.employeeId)?.name}</td>
                <td>{fmtTime(p.in)}</td>
                <td>{p.method}{p.offline && <Badge tone="gray">offline</Badge>}</td>
                <td>{p.flags.map((f) => <Badge key={f} tone="amber">{f}</Badge>)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function Timesheets() {
  const { s, cfg, act, me, toast } = useStore();
  const depts = useDepts();
  const [ws, setWs] = useState(weekStartOf(today()));
  const [deptF, setDeptF] = useState('');
  const [period, setPeriod] = useState<'weekly' | 'biweekly'>('weekly');
  const [expand, setExpand] = useState<string | null>(null);
  const [editPunch, setEditPunch] = useState<{ id: string; in: string; out: string } | null>(null);
  const ids = new Set(depts.filter((d) => !deptF || d.id === deptF).map((d) => d.id));
  const staff = s.employees.filter((e) => e.assignments.length && ids.has(primaryDeptId(s, e)));
  const weeks = period === 'biweekly' ? [ws, addDays(ws, 7)] : [ws];
  const isSup = ['supervisor', 'deptAdmin', 'sysAdmin'].includes(me.role);
  const isPay = ['payroll', 'sysAdmin'].includes(me.role);

  const rows = useMemo(() => staff.map((e) => {
    const pays = weeks.map((w) => computePay(s, cfg, e.id, w, 'actual'));
    const sched = weeks.reduce((a, w) => a + hoursInWeek(s, e.id, w), 0);
    const exc = weeks.flatMap((w) => timesheetExceptions(s, cfg, e.id, w));
    const st = s.timesheets.find((t) => t.key === `${e.id}|${ws}`);
    return {
      e, sched, exc, st,
      worked: pays.reduce((a, p) => a + p.hours, 0), reg: pays.reduce((a, p) => a + p.reg, 0), ot: pays.reduce((a, p) => a + p.ot, 0),
      dt: pays.reduce((a, p) => a + p.dt, 0), leave: pays.reduce((a, p) => a + p.leave, 0), gross: pays.reduce((a, p) => a + p.gross, 0),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [s, cfg, ws, period, deptF, depts.length]);

  const setStatus = (empIds: string[], level: 'supervisor' | 'payroll' | 'lock' | 'unlock' | 'reject') => {
    act(`Timesheet ${level}`, (d) => {
      for (const id of empIds) {
        const key = `${id}|${ws}`;
        let t = d.timesheets.find((x) => x.key === key);
        if (!t) { t = { key, locked: false }; d.timesheets.push(t); }
        if (t.locked && level !== 'unlock') continue;
        if (level === 'supervisor') t.supervisor = { by: me.id, at: nowISO() };
        if (level === 'payroll' && t.supervisor) t.payroll = { by: me.id, at: nowISO() };
        if (level === 'lock' && t.supervisor && t.payroll) { t.locked = true; notify(d, [id], 'ts', { date: fmtShort(ws), status: 'locked' }, 'timesheet'); }
        if (level === 'unlock') t.locked = false;
        if (level === 'reject') { t.supervisor = undefined; t.payroll = undefined; notify(d, [id], 'ts', { date: fmtShort(ws), status: 'denied' }, 'timesheet'); }
      }
    }, { category: 'Time', detail: `${empIds.length} timesheets · week of ${ws}` });
    toast(`${empIds.length} timesheet(s): ${level}`);
  };

  const statusBadge = (st?: (typeof rows)[number]['st']) => st?.locked ? <Badge tone="purple">🔒 Locked</Badge> : st?.payroll ? <Badge tone="green">Payroll ✓</Badge> : st?.supervisor ? <Badge tone="teal">Supervisor ✓</Badge> : <Badge>Pending</Badge>;

  return (
    <>
      <div className="toolbar">
        <div className="btn-group">
          <button className="btn" onClick={() => setWs(addDays(ws, -7))}>‹</button>
          <button className="btn" onClick={() => setWs(weekStartOf(today()))}>This week</button>
          <button className="btn" onClick={() => setWs(addDays(ws, 7))}>›</button>
        </div>
        <span>Week of <b>{fmtShort(ws)}</b>{period === 'biweekly' && <> – {fmtShort(addDays(ws, 13))}</>}</span>
        <select value={period} onChange={(e) => setPeriod(e.target.value as 'weekly')}><option value="weekly">Weekly</option><option value="biweekly">Biweekly</option></select>
        <select value={deptF} onChange={(e) => setDeptF(e.target.value)}><option value="">All departments</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        <span className="spacer" />
        {isSup && <button className="btn" onClick={() => setStatus(rows.filter((r) => !r.st?.supervisor && !r.exc.some((x) => x.severity === 'block')).map((r) => r.e.id), 'supervisor')}>Approve all clean (supervisor)</button>}
        {isPay && <button className="btn" onClick={() => setStatus(rows.filter((r) => r.st?.supervisor && !r.st?.payroll).map((r) => r.e.id), 'payroll')}>Payroll approve all</button>}
        {isPay && <button className="btn primary" onClick={() => setStatus(rows.filter((r) => r.st?.supervisor && r.st?.payroll && !r.st.locked).map((r) => r.e.id), 'lock')}>Lock approved</button>}
      </div>
      <div className="table-scroll">
        <table className="tbl">
          <thead><tr><th>Employee</th><th>Sched</th><th>Worked</th><th>REG</th><th>OT</th><th>DT</th><th>Leave</th><th>Est. gross</th><th>Exceptions</th><th>Status</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <Fragment key={r.e.id}>
                <tr className={expand === r.e.id ? 'sel' : ''}>
                  <td><button className="link" onClick={() => setExpand(expand === r.e.id ? null : r.e.id)}>{expand === r.e.id ? '▾' : '▸'} {r.e.name}</button><div className="muted small">{r.e.type} · {deptById(s, primaryDeptId(s, r.e)).name}</div></td>
                  <td>{round1(r.sched)}</td><td>{round1(r.worked)}</td><td>{round1(r.reg)}</td>
                  <td className={r.ot ? 'amber-text' : ''}>{round1(r.ot)}</td><td className={r.dt ? 'err-text' : ''}>{round1(r.dt)}</td><td>{round1(r.leave)}</td>
                  <td>${r.gross.toFixed(0)}</td>
                  <td>{r.exc.length ? <Badge tone={r.exc.some((x) => x.severity === 'block') ? 'red' : 'amber'}>{r.exc.length}</Badge> : <Badge tone="green">0</Badge>}</td>
                  <td>{statusBadge(r.st)}</td>
                  <td className="nowrap">
                    {isSup && !r.st?.supervisor && !r.st?.locked && <button className="btn tiny" onClick={() => setStatus([r.e.id], 'supervisor')}>Approve</button>}
                    {isPay && r.st?.supervisor && !r.st?.payroll && <button className="btn tiny" onClick={() => setStatus([r.e.id], 'payroll')}>Payroll ✓</button>}
                    {isPay && r.st?.payroll && !r.st.locked && <button className="btn tiny primary" onClick={() => setStatus([r.e.id], 'lock')}>Lock</button>}
                    {isPay && r.st?.locked && <button className="btn tiny ghost" onClick={() => setStatus([r.e.id], 'unlock')}>Unlock</button>}
                    {(isSup || isPay) && r.st?.supervisor && !r.st.locked && <button className="btn tiny ghost" onClick={() => setStatus([r.e.id], 'reject')}>Reject</button>}
                  </td>
                </tr>
                {expand === r.e.id && (
                  <tr><td colSpan={11}>
                    <DailyDetail empId={r.e.id} weeks={weeks} locked={!!r.st?.locked} onEdit={(p) => setEditPunch(p)} />
                  </td></tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">Approval levels: supervisor → payroll → lock. Locked timesheets can't be edited and are the only ones included in payroll export.</p>
      {editPunch && <PunchEdit p={editPunch} onClose={() => setEditPunch(null)} />}
    </>
  );
}

function DailyDetail({ empId, weeks, locked, onEdit }: { empId: string; weeks: string[]; locked: boolean; onEdit: (p: { id: string; in: string; out: string }) => void }) {
  const { s, cfg } = useStore();
  const days = weeks.flatMap((w) => Array.from({ length: 7 }, (_, i) => addDays(w, i)));
  const exc = weeks.flatMap((w) => timesheetExceptions(s, cfg, empId, w));
  const pay = weeks.map((w) => computePay(s, cfg, empId, w, 'actual'));
  return (
    <div className="daily">
      <table className="tbl inner">
        <thead><tr><th>Day</th><th>Scheduled</th><th>Punches</th><th>Hours</th><th>Exceptions</th></tr></thead>
        <tbody>
          {days.map((d) => {
            const sh = s.shifts.filter((x) => x.employeeId === empId && x.date === d);
            const ps = s.punches.filter((p) => p.employeeId === empId && toLocalDate(p.in) === d);
            const ex = exc.filter((x) => x.date === d);
            if (!sh.length && !ps.length && !ex.length) return null;
            return (
              <tr key={d}>
                <td>{fmtShort(d)}</td>
                <td>{sh.map((x) => <div key={x.id}>{x.start}–{x.end} <span className="muted">{posById(s, x.positionId).name}</span></div>)}</td>
                <td>{ps.map((p) => (
                  <div key={p.id}>
                    {fmtTime(p.in)} → {p.out ? fmtTime(p.out) : <b className="err-text">missing</b>} <span className="muted small">{p.method}</span>
                    {p.edited && <Badge tone="blue" title={`${p.edited.reason} (by ${empById(s, p.edited.by)?.name})`}>edited</Badge>}
                    {!locked && <button className="link small" onClick={() => onEdit({ id: p.id, in: p.in, out: p.out ?? '' })}> edit</button>}
                  </div>
                ))}</td>
                <td>{round1(ps.reduce((a, p) => a + punchHours(p), 0))}</td>
                <td>{ex.map((x, i) => <Badge key={i} tone={x.severity === 'block' ? 'red' : 'amber'}>{x.type}: {x.detail}</Badge>)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="pay-lines">
        {pay.flatMap((p) => p.lines).map((l, i) => <span key={i} className="pay-line"><b>{l.code}</b> {l.hours}h × ${l.rate} = ${l.amount.toFixed(2)}</span>)}
      </div>
    </div>
  );
}

const toLocalInput = (iso: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

function PunchEdit({ p, onClose }: { p: { id: string; in: string; out: string }; onClose: () => void }) {
  const { act, me, toast } = useStore();
  const [inT, setIn] = useState(toLocalInput(p.in));
  const [outT, setOut] = useState(toLocalInput(p.out));
  const [reason, setReason] = useState('');
  return (
    <Modal title="Edit punch" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!reason} onClick={() => {
      act('Punch edited', (d) => {
        const x = d.punches.find((y) => y.id === p.id)!;
        x.in = new Date(inT).toISOString();
        x.out = outT ? new Date(outT).toISOString() : null;
        x.edited = { by: me.id, at: nowISO(), reason };
      }, { category: 'Time', detail: reason });
      toast('Punch updated and logged in the audit trail'); onClose();
    }}>Save</button></>}>
      <div className="form-grid">
        <Field label="In"><input type="datetime-local" value={inT} onChange={(e) => setIn(e.target.value)} /></Field>
        <Field label="Out"><input type="datetime-local" value={outT} onChange={(e) => setOut(e.target.value)} /></Field>
      </div>
      <Field label="Reason (required, audited)"><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Forgot to clock out, confirmed by charge nurse" /></Field>
    </Modal>
  );
}

function Exceptions() {
  const { s, cfg, act, me, toast } = useStore();
  const depts = useDepts();
  const ids = new Set(depts.map((d) => d.id));
  const [ws, setWs] = useState(weekStartOf(today()));
  const staff = s.employees.filter((e) => e.assignments.length && ids.has(primaryDeptId(s, e)));
  const all = staff.flatMap((e) => timesheetExceptions(s, cfg, e.id, ws).map((x) => ({ ...x, e })));
  const byType = all.reduce<Record<string, number>>((a, x) => ({ ...a, [x.type]: (a[x.type] ?? 0) + 1 }), {});

  const fixMissingOut = (punchId: string, shiftId?: string) => act('Missing out-punch resolved', (d) => {
    const p = d.punches.find((x) => x.id === punchId)!;
    const sh = shiftId ? d.shifts.find((x) => x.id === shiftId) : undefined;
    p.out = sh ? shiftEnd(sh).toISOString() : new Date(new Date(p.in).getTime() + 8 * 3600000).toISOString();
    p.edited = { by: me.id, at: nowISO(), reason: 'Set to scheduled end (missing out-punch)' };
  }, { category: 'Time' });
  const markAbsent = (empId: string, date: string, shiftId?: string) => act('No-show recorded as sick leave', (d) => {
    const sh = shiftId ? d.shifts.find((x) => x.id === shiftId) : undefined;
    const hrs = sh ? (shiftEnd(sh).getTime() - shiftStart(sh).getTime()) / 3600000 : 8;
    d.leaves.push({ id: uid('lv'), employeeId: empId, type: 'Sick', start: date, end: date, hoursPerDay: hrs, intermittent: false, status: 'approved', reason: 'Recorded from no-show exception', requestedAt: nowISO(), custom: {} });
  }, { category: 'Time' });
  const approveOT = (empId: string) => act('Overtime approved retroactively', (d) => {
    d.shifts.filter((x) => x.employeeId === empId && x.date >= ws && x.date < addDays(ws, 7)).forEach((x) => { x.otApproved = true; });
  }, { category: 'Time' });

  return (
    <>
      <div className="toolbar">
        <div className="btn-group">
          <button className="btn" onClick={() => setWs(addDays(ws, -7))}>‹</button>
          <button className="btn" onClick={() => setWs(weekStartOf(today()))}>This week</button>
          <button className="btn" onClick={() => setWs(addDays(ws, 7))}>›</button>
        </div>
        <span>Week of <b>{fmtShort(ws)}</b></span>
        {Object.entries(byType).map(([k, v]) => <Badge key={k} tone="amber">{k}: {v}</Badge>)}
      </div>
      <table className="tbl">
        <thead><tr><th>Date</th><th>Employee</th><th>Type</th><th>Detail</th><th>Resolve</th></tr></thead>
        <tbody>
          {all.map((x, i) => (
            <tr key={i}>
              <td>{fmtShort(x.date)}</td>
              <td>{x.e.name}</td>
              <td><Badge tone={x.severity === 'block' ? 'red' : 'amber'}>{x.type}</Badge></td>
              <td>{x.detail}</td>
              <td>
                {x.type === 'Missing out-punch' && x.punchId && <button className="btn tiny" onClick={() => { fixMissingOut(x.punchId!, x.shiftId); toast('Out-punch set to scheduled end'); }}>Set to shift end</button>}
                {x.type === 'No-show' && <button className="btn tiny" onClick={() => { markAbsent(x.e.id, x.date, x.shiftId);toast('Recorded as sick leave'); }}>Record as sick</button>}
                {x.type === 'Unapproved OT' && <button className="btn tiny" onClick={() => { approveOT(x.e.id); toast('Overtime approved'); }}>Approve OT</button>}
                {(x.type === 'Late in' || x.type === 'Early out' || x.type === 'Punch flag' || x.type === 'Unscheduled') && <span className="muted small">Review in timesheet</span>}
              </td>
            </tr>
          ))}
          {all.length === 0 && <tr><td colSpan={5} className="muted">No exceptions this week.</td></tr>}
        </tbody>
      </table>
    </>
  );
}
