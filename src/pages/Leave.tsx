import { useState } from 'react';
import { useStore } from '../store';
import { useDepts } from '../lib/hooks';
import { Badge, Card, Field, Modal, PageHead, Tabs } from '../components/ui';
import { coverage, deptById, empById, primaryDeptId, posById } from '../lib/engine';
import { addDays, diffDays, fmtDow, fmtShort, nowISO, round1, today, uid, weekStartOf, atTime, shiftStart, shiftEnd } from '../lib/dates';
import { decideApproval, finalizeLeave, runAccruals, startApproval } from '../lib/actions';
import { LEAVE_TYPES, type LeaveRequest, type LeaveType, type State } from '../types';

export function staffingImpact(s: State, l: LeaveRequest) {
  const emp = empById(s, l.employeeId)!;
  const out: { date: string; text: string; short: boolean }[] = [];
  const days = Math.min(14, diffDays(l.start, l.end) + 1);
  for (let i = 0; i < days; i++) {
    const date = addDays(l.start, i);
    const mine = s.shifts.filter((x) => x.employeeId === emp.id && x.date === date);
    if (!mine.length) continue;
    for (const sh of mine) {
      const deptId = posById(s, sh.positionId).departmentId;
      const c = coverage(s, deptId, date);
      const coversDay = shiftStart(sh) <= atTime(date, '12:00') && shiftEnd(sh) > atTime(date, '12:00');
      const after = coversDay ? c.day - 1 : c.night - 1;
      const min = coversDay ? c.minDay : c.minNight;
      out.push({ date, short: after < min, text: `${fmtDow(date)} ${fmtShort(date)} ${coversDay ? 'day' : 'night'}: ${after}/${min} after leave` });
    }
  }
  return out;
}

export default function Leave() {
  const [tab, setTab] = useState<'requests' | 'balances' | 'calendar'>('requests');
  const [newReq, setNewReq] = useState(false);
  const { can } = useStore();
  return (
    <div>
      <PageHead title="Leave & PTO" sub="Vacation, sick, comp time, parental and FMLA (including intermittent), with accruals. Staffing impact is shown before you approve." actions={can('leave.approve') && <button className="btn primary" onClick={() => setNewReq(true)}>+ Leave request</button>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'requests', label: 'Requests' }, { id: 'balances', label: 'Balances & accruals' }, { id: 'calendar', label: 'Team calendar' }]} />
      {tab === 'requests' && <Requests />}
      {tab === 'balances' && <Balances />}
      {tab === 'calendar' && <Calendar />}
      {newReq && <LeaveForm onClose={() => setNewReq(false)} />}
    </div>
  );
}

function Requests() {
  const { s, cfg, act, me, can, toast } = useStore();
  const depts = useDepts();
  const ids = new Set(depts.map((d) => d.id));
  const [filter, setFilter] = useState<'pending' | 'all'>('pending');
  const list = s.leaves
    .filter((l) => { const e = empById(s, l.employeeId); return e && ids.has(primaryDeptId(s, e)); })
    .filter((l) => filter === 'all' || l.status === 'pending')
    .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
  const decide = (l: LeaveRequest, decision: 'approved' | 'denied') => {
    act(`Leave ${decision}`, (d) => {
      if (l.approvalId) decideApproval(d, cfg, l.approvalId, d.employees.find((e) => e.id === me.id)!, decision);
      else finalizeLeave(d, l.id, decision, d.employees.find((e) => e.id === me.id)!);
    }, { silent: true });
    toast(`Leave ${decision}${decision === 'approved' ? '. Affected shifts were moved to open shifts.' : ''}`);
  };
  return (
    <>
      <div className="toolbar"><select value={filter} onChange={(e) => setFilter(e.target.value as 'all')}><option value="pending">Pending</option><option value="all">All</option></select></div>
      <div className="cards-list">
        {list.map((l) => {
          const e = empById(s, l.employeeId)!;
          const impact = staffingImpact(s, l);
          const ap = s.approvals.find((a) => a.id === l.approvalId);
          const days = diffDays(l.start, l.end) + 1;
          const hours = l.intermittent ? l.hoursPerDay : days * l.hoursPerDay;
          const bal = e.balances[l.type];
          return (
            <Card key={l.id} className="leave-card">
              <div className="row between">
                <div><b>{e.name}</b> · {l.type}{l.intermittent && <Badge tone="purple">intermittent</Badge>}<div className="muted small">{fmtShort(l.start)} → {fmtShort(l.end)} · {l.intermittent ? `up to ${l.hoursPerDay} h/day` : `${round1(hours)} h`} · requested {fmtShort(l.requestedAt.slice(0, 10))}</div></div>
                <Badge tone={l.status === 'approved' ? 'green' : l.status === 'denied' ? 'red' : 'amber'}>{l.status}</Badge>
              </div>
              <p>{l.reason}</p>
              {Object.entries(l.custom).filter(([, v]) => v).map(([k, v]) => <div key={k} className="muted small">{cfg.customFields.find((f) => f.id === k)?.label ?? k}: {v}</div>)}
              <div className="row gap wrap small">
                <span>Balance: <b>{round1(bal)} h</b>{l.type !== 'FMLA' && !l.intermittent && bal < hours && <Badge tone="red">insufficient</Badge>}</span>
                {l.type === 'FMLA' && <span className="muted">FMLA entitlement tracks 12 weeks per rolling year</span>}
              </div>
              <div className="impact">
                <b>Staffing impact</b>
                {impact.length === 0 ? <span className="muted"> No scheduled shifts affected</span> : impact.map((x, i) => <Badge key={i} tone={x.short ? 'red' : 'green'}>{x.text}</Badge>)}
              </div>
              {ap && <div className="steps">{ap.steps.map((st, i) => <span key={i} className={`step ${st.status}`}>{st.label}{st.by && ` · ${empById(s, st.by)?.name}`}</span>)}</div>}
              {l.status === 'pending' && can('leave.approve') && (
                <div className="row gap"><button className="btn primary small" onClick={() => decide(l, 'approved')}>Approve</button><button className="btn ghost small" onClick={() => decide(l, 'denied')}>Deny</button></div>
              )}
            </Card>
          );
        })}
        {list.length === 0 && <p className="muted">No leave requests.</p>}
      </div>
    </>
  );
}

export function LeaveForm({ onClose, forEmpId }: { onClose: () => void; forEmpId?: string }) {
  const { s, cfg, act, me, toast } = useStore();
  const depts = useDepts();
  const ids = new Set(depts.map((d) => d.id));
  const staff = forEmpId ? s.employees.filter((e) => e.id === forEmpId) : s.employees.filter((e) => e.assignments.length && ids.has(primaryDeptId(s, e)));
  const [f, setF] = useState<LeaveRequest>({ id: uid('lv'), employeeId: staff[0]?.id ?? '', type: 'Vacation', start: addDays(today(), 7), end: addDays(today(), 7), hoursPerDay: 8, intermittent: false, status: 'pending', reason: '', requestedAt: nowISO(), custom: {} });
  const fields = cfg.customFields.filter((c) => c.target === 'leave');
  const missing = fields.some((c) => c.required && !f.custom[c.id]);
  const impact = f.employeeId ? staffingImpact(s, f) : [];
  return (
    <Modal title="Leave request" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!f.employeeId || missing || f.end < f.start} onClick={() => {
      act('Leave requested', (d) => {
        const e = d.employees.find((x) => x.id === f.employeeId)!;
        const l = { ...f, requestedAt: nowISO() };
        d.leaves.push(l);
        const ap = startApproval(d, cfg, 'leave', l.id, `${e.name} – ${l.type} ${l.start} → ${l.end}`, me.id, primaryDeptId(d, e));
        if (ap) d.leaves[d.leaves.length - 1].approvalId = ap.id;
        else finalizeLeave(d, l.id, 'approved', d.employees.find((x) => x.id === me.id)!);
      }, { category: 'Leave' });
      toast('Leave request submitted for approval'); onClose();
    }}>Submit</button></>}>
      <div className="form-grid">
        {!forEmpId && <Field label="Employee"><select value={f.employeeId} onChange={(e) => setF({ ...f, employeeId: e.target.value })}>{staff.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></Field>}
        <Field label="Type"><select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as LeaveType })}>{LEAVE_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
        <Field label="Start"><input type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value, end: e.target.value > f.end ? e.target.value : f.end })} /></Field>
        <Field label="End"><input type="date" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></Field>
        <Field label="Hours per day"><input type="number" min={1} max={24} value={f.hoursPerDay} onChange={(e) => setF({ ...f, hoursPerDay: Number(e.target.value) })} /></Field>
        <Field label="Intermittent"><select value={f.intermittent ? 'y' : 'n'} onChange={(e) => setF({ ...f, intermittent: e.target.value === 'y' })}><option value="n">No: continuous</option><option value="y">Yes: as needed</option></select></Field>
      </div>
      <Field label="Reason"><input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
      {fields.map((c) => (
        <Field key={c.id} label={`${c.label}${c.required ? ' *' : ''}`}>
          {c.type === 'select' ? <select value={f.custom[c.id] ?? ''} onChange={(e) => setF({ ...f, custom: { ...f.custom, [c.id]: e.target.value } })}><option value="" />{c.options.map((o) => <option key={o}>{o}</option>)}</select>
            : c.type === 'checkbox' ? <input type="checkbox" checked={f.custom[c.id] === 'true'} onChange={(e) => setF({ ...f, custom: { ...f.custom, [c.id]: String(e.target.checked) } })} />
              : <input type={c.type === 'date' ? 'date' : 'text'} value={f.custom[c.id] ?? ''} onChange={(e) => setF({ ...f, custom: { ...f.custom, [c.id]: e.target.value } })} />}
        </Field>
      ))}
      {f.employeeId && <p className="small">Balance: <b>{round1(empById(s, f.employeeId)!.balances[f.type])} h</b> {f.type}</p>}
      <div className="impact"><b>Staffing impact</b> {impact.length === 0 ? <span className="muted">No scheduled shifts affected</span> : impact.map((x, i) => <Badge key={i} tone={x.short ? 'red' : 'green'}>{x.text}</Badge>)}</div>
    </Modal>
  );
}

function Balances() {
  const { s, act, me, can, toast } = useStore();
  const depts = useDepts();
  const ids = new Set(depts.map((d) => d.id));
  const staff = s.employees.filter((e) => e.assignments.length && ids.has(primaryDeptId(s, e)));
  const [adj, setAdj] = useState<{ empId: string; type: LeaveType; hours: number; reason: string } | null>(null);
  return (
    <>
      <div className="toolbar">
        <span className="muted">Last accrual run: {s.lastAccrualRun ? new Date(s.lastAccrualRun).toLocaleString() : 'never (in this demo)'}</span>
        <span className="spacer" />
        {(can('people.edit') || can('payroll.export') || me.role === 'supervisor') && <button className="btn" onClick={() => { act('Accruals', (d) => runAccruals(d, me.id), { silent: true }); toast('Pay-period accruals posted'); }}>Run pay-period accruals</button>}
      </div>
      <table className="tbl">
        <thead><tr><th>Employee</th><th>Type</th>{LEAVE_TYPES.map((t) => <th key={t}>{t}</th>)}<th>Accrual / period</th><th /></tr></thead>
        <tbody>
          {staff.map((e) => (
            <tr key={e.id}>
              <td>{e.name}</td><td className="muted">{e.type}</td>
              {LEAVE_TYPES.map((t) => <td key={t}>{round1(e.balances[t])}</td>)}
              <td className="small">VAC {e.accrual.Vacation} · SICK {e.accrual.Sick}</td>
              <td>{can('people.edit') || me.role === 'sysAdmin' || me.role === 'payroll' ? <button className="btn tiny ghost" onClick={() => setAdj({ empId: e.id, type: 'Vacation', hours: 8, reason: '' })}>Adjust</button> : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {adj && (
        <Modal title={`Adjust balance · ${empById(s, adj.empId)?.name}`} onClose={() => setAdj(null)} footer={<button className="btn primary" disabled={!adj.reason} onClick={() => {
          act('Leave balance adjusted', (d) => { const e = d.employees.find((x) => x.id === adj.empId)!; e.balances[adj.type] += adj.hours; }, { category: 'Leave', detail: `${adj.type} ${adj.hours > 0 ? '+' : ''}${adj.hours} h · ${adj.reason}` });
          setAdj(null);
        }}>Apply</button>}>
          <div className="form-grid">
            <Field label="Type"><select value={adj.type} onChange={(e) => setAdj({ ...adj, type: e.target.value as LeaveType })}>{LEAVE_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
            <Field label="Hours (+/−)"><input type="number" value={adj.hours} onChange={(e) => setAdj({ ...adj, hours: Number(e.target.value) })} /></Field>
          </div>
          <Field label="Reason"><input value={adj.reason} onChange={(e) => setAdj({ ...adj, reason: e.target.value })} /></Field>
        </Modal>
      )}
    </>
  );
}

function Calendar() {
  const { s } = useStore();
  const depts = useDepts();
  const ids = new Set(depts.map((d) => d.id));
  const start = weekStartOf(today());
  const days = Array.from({ length: 28 }, (_, i) => addDays(start, i));
  const staff = s.employees.filter((e) => e.assignments.length && ids.has(primaryDeptId(s, e)));
  return (
    <div className="table-scroll">
      <table className="tbl cal">
        <thead><tr><th>Employee</th>{days.map((d) => <th key={d} className={d === today() ? 'today' : ''}>{fmtDow(d).slice(0, 2)}<br />{d.slice(8)}</th>)}</tr></thead>
        <tbody>
          {staff.map((e) => (
            <tr key={e.id}>
              <td className="nowrap">{e.name} <span className="muted small">{deptById(s, primaryDeptId(s, e)).name.split(' ')[0]}</span></td>
              {days.map((d) => {
                const l = s.leaves.find((x) => x.employeeId === e.id && x.status !== 'denied' && x.status !== 'cancelled' && d >= x.start && d <= x.end);
                return <td key={d} className={l ? `lv ${l.status} ${l.type}` : ''} title={l ? `${l.type} (${l.status})` : ''}>{l ? l.type[0] : ''}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">V vacation · S sick · C comp · P parental · F FMLA · faded = pending</p>
    </div>
  );
}
