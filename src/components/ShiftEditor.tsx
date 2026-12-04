import { useMemo, useState } from 'react';
import type { Shift } from '../types';
import { useStore } from '../store';
import { Field, Modal, ViolationList, Badge } from './ui';
import { deptById, eligiblePool, evaluate, hasBlock, posById } from '../lib/engine';
import { shiftHours, uid, round1, nowISO } from '../lib/dates';
import { audit, notify, shiftVars, startApproval } from '../lib/actions';

export const TEMPLATES = [
  { id: 'd12', label: 'Day 12h · 07:00–19:00', start: '07:00', end: '19:00' },
  { id: 'n12', label: 'Night 12h · 19:00–07:00', start: '19:00', end: '07:00' },
  { id: 'd8', label: 'Day 8h · 07:00–15:00', start: '07:00', end: '15:00' },
  { id: 'e8', label: 'Evening 8h · 15:00–23:00', start: '15:00', end: '23:00' },
  { id: 'n8', label: 'Night 8h · 23:00–07:00', start: '23:00', end: '07:00' },
  { id: 't24', label: '24h tour · 07:00–07:00', start: '07:00', end: '07:00' },
  { id: 'pool', label: 'Pool 10:00–18:00', start: '10:00', end: '18:00' },
  { id: 'split', label: 'Split AM · 06:00–10:00', start: '06:00', end: '10:00' },
  { id: 'oncall', label: 'On-call · 17:00–08:00', start: '17:00', end: '08:00' },
];

export function ShiftEditor({ shift, deptId, onClose }: { shift: Shift; deptId: string; onClose: () => void }) {
  const { s, cfg, act, can, me, toast } = useStore();
  const isNew = !s.shifts.some((x) => x.id === shift.id);
  const [d, setD] = useState<Shift>(shift);
  const [reason, setReason] = useState('');
  const dept = deptById(s, deptId);
  const positions = s.positions.filter((p) => p.departmentId === deptId);

  const pool = useMemo(() => eligiblePool(s, cfg, { ...d, employeeId: null }), [s, cfg, d]);
  const violations = useMemo(() => (d.employeeId ? evaluate(s, cfg, d, d.employeeId) : []), [s, cfg, d]);
  const blocked = hasBlock(violations);
  const otTriggered = violations.some((v) => v.ruleId === 'r-ot' || v.message.includes('overtime'));
  const canEdit = can('schedule.edit');

  const save = () => {
    if (blocked && !reason.trim()) { toast('Override reason is required for hard stops', 'err'); return; }
    act(isNew ? 'Shift created' : 'Shift updated', (st) => {
      const prev = st.shifts.find((x) => x.id === d.id);
      const next: Shift = { ...d, status: d.employeeId ? 'scheduled' : (d.status === 'offered' ? 'offered' : 'open') };
      if (!d.employeeId && !next.openReason) next.openReason = 'Vacancy';
      if (blocked) {
        next.override = { by: me.id, reason, at: nowISO(), rules: violations.filter((v) => v.severity === 'block').map((v) => v.rule) };
        audit(st, me.id, 'Hard-stop override', 'Compliance', `${violations.filter((v) => v.severity === 'block').map((v) => v.rule).join(', ')} · ${reason}`);
        startApproval(st, cfg, 'override', d.id, `Override on ${d.date} ${d.start}: ${next.override.rules.join(', ')}`, me.id, deptId);
      }
      if (prev) Object.assign(prev, next); else st.shifts.push(next);
      if (d.employeeId && otTriggered && !d.otApproved) {
        const emp = st.employees.find((e) => e.id === d.employeeId)!;
        const ap = startApproval(st, cfg, 'overtime', d.id, `Overtime: ${emp.name} ${d.date} ${d.start}–${d.end}`, me.id, deptId);
        if (!ap) (prev ?? next).otApproved = true;
      }
      if (prev && prev.employeeId && prev.employeeId !== d.employeeId) notify(st, [prev.employeeId], 'removed', shiftVars(st, prev), 'schedule');
      if (d.employeeId) notify(st, [d.employeeId], 'changed', shiftVars(st, next), 'schedule', ['calendar']);
    }, { category: 'Schedule', detail: `${dept.name} ${d.date} ${d.start}–${d.end}` });
    toast(isNew ? 'Shift created' : 'Shift saved');
    onClose();
  };

  const remove = () => {
    act('Shift deleted', (st) => {
      const prev = st.shifts.find((x) => x.id === d.id);
      if (prev?.employeeId) notify(st, [prev.employeeId], 'removed', shiftVars(st, prev), 'schedule');
      st.shifts = st.shifts.filter((x) => x.id !== d.id);
    }, { category: 'Schedule', detail: `${d.date} ${d.start}` });
    onClose();
  };

  const sickCall = () => {
    const who = s.employees.find((e) => e.id === d.employeeId);
    act('Sick call recorded – vacancy created', (st) => {
      const x = st.shifts.find((y) => y.id === d.id);
      if (!x) return;
      x.employeeId = null; x.status = 'open'; x.bids = [];
      x.openReason = `Sick call ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} – ${who?.name}`;
    }, { category: 'Open shifts', detail: `${who?.name} ${d.date}` });
    toast('Shift moved to the open-shift pool');
    onClose();
  };

  return (
    <Modal
      wide
      title={<>{isNew ? 'New shift' : 'Edit shift'} <span className="muted">· {dept.name}</span></>}
      onClose={onClose}
      footer={
        <>
          {!isNew && canEdit && <button className="btn danger ghost" onClick={remove}>Delete</button>}
          {!isNew && canEdit && d.employeeId && <button className="btn ghost" onClick={sickCall}>Record sick call</button>}
          <span className="spacer" />
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!canEdit || (blocked && !can('override'))} onClick={save}>
            {blocked ? 'Override & save' : 'Save shift'}
          </button>
        </>
      }
    >
      <div className="grid2">
        <div>
          <div className="form-grid">
            <Field label="Date"><input type="date" value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} /></Field>
            <Field label="Position">
              <select value={d.positionId} onChange={(e) => setD({ ...d, positionId: e.target.value })}>
                {positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Template">
              <select value="" onChange={(e) => { const t = TEMPLATES.find((x) => x.id === e.target.value); if (t) setD({ ...d, start: t.start, end: t.end }); }}>
                <option value="">Apply a template…</option>
                {TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </Field>
            <div className="row gap">
              <Field label="Start"><input type="time" value={d.start} onChange={(e) => setD({ ...d, start: e.target.value })} /></Field>
              <Field label="End"><input type="time" value={d.end} onChange={(e) => setD({ ...d, end: e.target.value })} /></Field>
            </div>
          </div>
          <p className="muted small">{round1(shiftHours(d))} h{d.end <= d.start ? ' · overnight' : ''} · {posById(s, d.positionId).union ?? 'Non-represented'}</p>

          <Field label="Assigned to">
            <select value={d.employeeId ?? ''} onChange={(e) => setD({ ...d, employeeId: e.target.value || null })}>
              <option value="">— Leave open (vacancy) —</option>
              {pool.map((c) => (
                <option key={c.emp.id} value={c.emp.id}>
                  {hasBlock(c.violations) ? '⛔ ' : c.violations.length ? '⚠ ' : '✓ '}{c.emp.name} · {round1(c.weekHours)} h wk · {c.reason}
                </option>
              ))}
              {d.employeeId && !pool.some((c) => c.emp.id === d.employeeId) && (
                <option value={d.employeeId}>{s.employees.find((e) => e.id === d.employeeId)?.name}</option>
              )}
            </select>
          </Field>

          <Field label="Premiums">
            <div className="chips">
              {cfg.pay.premiums.map((p) => (
                <label key={p.code} className="chip-check">
                  <input type="checkbox" checked={d.premiums.includes(p.code)} onChange={(e) => setD({ ...d, premiums: e.target.checked ? [...d.premiums, p.code] : d.premiums.filter((x) => x !== p.code) })} />
                  {p.name} (+${p.perHour}/h)
                </label>
              ))}
            </div>
          </Field>
          <div className="form-grid">
            <Field label="Grant allocation">
              <select value={d.grantId ?? ''} onChange={(e) => setD({ ...d, grantId: e.target.value || undefined })}>
                <option value="">None (operating budget)</option>
                {s.grants.filter((g) => g.departmentIds.includes(deptId)).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </Field>
            <Field label="Note"><input value={d.note ?? ''} onChange={(e) => setD({ ...d, note: e.target.value })} placeholder="Optional" /></Field>
          </div>
        </div>
        <div>
          <h4>Labor rule check</h4>
          {d.employeeId ? <ViolationList v={violations} /> : <p className="muted">Pick an employee to check union, legal and credential rules.</p>}
          {blocked && (
            <div className="override-box">
              {can('override') ? (
                <Field label="Override reason (logged and sent for compliance review)">
                  <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Mass-casualty incident; no qualified alternatives" />
                </Field>
              ) : <p className="err-text">You do not have permission to override hard stops.</p>}
            </div>
          )}
          {otTriggered && d.employeeId && !d.otApproved && (
            <p className="note amber">⏱ This assignment creates overtime. Saving it starts the <b>Overtime approval</b> workflow.</p>
          )}
          {d.override && <p className="note">Previously overridden by {s.employees.find((e) => e.id === d.override!.by)?.name}: “{d.override.reason}”</p>}
          <h4 style={{ marginTop: 16 }}>Eligible pool <Badge tone="teal">ordered by {dept.orderingMode}</Badge></h4>
          <div className="pool-list">
            {pool.slice(0, 8).map((c) => (
              <button key={c.emp.id} className={`pool-item ${d.employeeId === c.emp.id ? 'sel' : ''}`} onClick={() => setD({ ...d, employeeId: c.emp.id })}>
                <span className="rank">#{c.rank}</span>
                <span className="grow">{c.emp.name}<br /><span className="muted small">{c.reason} · {round1(c.weekHours)} h this week</span></span>
                {hasBlock(c.violations) ? <Badge tone="red">blocked</Badge> : c.violations.length ? <Badge tone="amber">{c.violations.length} warn</Badge> : <Badge tone="green">clear</Badge>}
              </button>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}

export const newShift = (date: string, positionId: string, start = '07:00', end = '19:00'): Shift => ({
  id: uid('sh'), date, start, end, positionId, employeeId: null, status: 'open', bids: [], premiums: [],
});
