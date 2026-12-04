import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { useDepts } from '../lib/hooks';
import { Avatar, Badge, Card, Field, Modal, PageHead, Tabs, Toggle } from '../components/ui';
import { deptById, empById, empDeptIds, expiringCredentials, hoursInWeek, posById, primaryDeptId } from '../lib/engine';
import { addDays, diffDays, round1, today, uid, weekStartOf } from '../lib/dates';
import { notify } from '../lib/actions';
import { WORKER_TYPES, type Employee, type EmpStatus, ROLE_LABEL, type RoleKey } from '../types';

const ONBOARD = ['Offer letter signed', 'I-9 & W-4 submitted', 'Background check cleared', 'Credentials verified', 'Badge & system access issued', 'Orientation completed'];
const OFFBOARD = ['Final timesheet approved', 'Badge & keys returned', 'System access revoked (SCIM)', 'Leave payout calculated', 'Exit interview'];

export default function People() {
  const [tab, setTab] = useState<'directory' | 'org' | 'creds' | 'lifecycle'>('directory');
  const [adding, setAdding] = useState(false);
  const { can } = useStore();
  return (
    <div>
      <PageHead title="People" sub="One workforce record for every worker type, with multiple job assignments and pay rates, credentials, org hierarchy and lifecycle." actions={can('people.edit') && <button className="btn primary" onClick={() => setAdding(true)}>+ New hire</button>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'directory', label: 'Directory' }, { id: 'org', label: 'Org hierarchy' }, { id: 'creds', label: 'Credentials' }, { id: 'lifecycle', label: 'Onboarding / offboarding' }]} />
      {tab === 'directory' && <Directory />}
      {tab === 'org' && <OrgTree />}
      {tab === 'creds' && <CredMatrix />}
      {tab === 'lifecycle' && <Lifecycle />}
      {adding && <NewHire onClose={() => setAdding(false)} />}
    </div>
  );
}

function useStaff() {
  const { s } = useStore();
  const depts = useDepts();
  const ids = new Set(depts.map((d) => d.id));
  return s.employees.filter((e) => (e.assignments.length ? empDeptIds(s, e).some((d) => ids.has(d)) : (!s.activeEntityId || e.entityId === s.activeEntityId)));
}

function Directory() {
  const { s } = useStore();
  const staff = useStaff();
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const ws = weekStartOf(today());
  const list = staff.filter((e) => (!q || `${e.name} ${e.email} ${e.badge} ${e.title ?? ''}`.toLowerCase().includes(q.toLowerCase())) && (!type || e.type === type) && (!status || e.status === status));
  return (
    <>
      <div className="toolbar">
        <input placeholder="Search name, email, badge…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={type} onChange={(e) => setType(e.target.value)}><option value="">All worker types</option>{WORKER_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
        <select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{['Active', 'Onboarding', 'Offboarding', 'Terminated'].map((t) => <option key={t}>{t}</option>)}</select>
        <span className="muted">{list.length} people</span>
      </div>
      <table className="tbl">
        <thead><tr><th>Name</th><th>Type</th><th>Job assignments</th><th>Supervisor</th><th>Seniority</th><th>This week</th><th>Credentials</th><th>Status</th></tr></thead>
        <tbody>
          {list.map((e) => {
            const exp = e.credentials.filter((c) => diffDays(today(), c.expires) <= 30);
            return (
              <tr key={e.id} className="clickable" onClick={() => setOpen(e.id)}>
                <td><div className="row gap-s"><Avatar name={e.name} size={26} /><div><b>{e.name}</b><div className="muted small">{e.title ?? e.email}</div></div></div></td>
                <td>{e.type}{e.role !== 'employee' && <div><Badge tone="purple">{ROLE_LABEL[e.role]}</Badge></div>}</td>
                <td className="small">{e.assignments.map((a) => <div key={a.id}>{posById(s, a.positionId).name} · {deptById(s, posById(s, a.positionId).departmentId).name} · ${a.payRate.toFixed(2)}{a.primary && ' ★'}</div>)}</td>
                <td>{empById(s, e.supervisorId)?.name ?? '—'}</td>
                <td>{e.seniorityDate}</td>
                <td>{round1(hoursInWeek(s, e.id, ws))} h</td>
                <td>{exp.length ? exp.map((c) => <Badge key={c.name} tone={c.expires < today() ? 'red' : 'amber'}>{c.name}</Badge>) : <Badge tone="green">{e.credentials.length} current</Badge>}</td>
                <td><Badge tone={e.status === 'Active' ? 'green' : e.status === 'Terminated' ? 'red' : 'amber'}>{e.status}</Badge></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {open && <Profile empId={open} onClose={() => setOpen(null)} />}
    </>
  );
}

export function Profile({ empId, onClose }: { empId: string; onClose: () => void }) {
  const { s, cfg, act, can, toast } = useStore();
  const orig = empById(s, empId)!;
  const [e, setE] = useState<Employee>(structuredClone(orig));
  const [tab, setTab] = useState<'record' | 'jobs' | 'creds' | 'prefs' | 'history'>('record');
  const [transfer, setTransfer] = useState({ positionId: '', rate: 0, effective: addDays(today(), 7) });
  const editable = can('people.edit');
  const fields = cfg.customFields.filter((c) => c.target === 'employee');
  const history = s.audit.filter((a) => a.detail?.includes(orig.name) || a.actorId === orig.id).slice(0, 25);

  const save = () => {
    act('Employee record updated', (d) => { const i = d.employees.findIndex((x) => x.id === e.id); d.employees[i] = e; }, { category: 'People', detail: e.name });
    toast('Saved'); onClose();
  };

  return (
    <Modal wide title={<><Avatar name={e.name} /> {e.name} <span className="muted">· {e.badge}</span></>} onClose={onClose} footer={editable && <><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'record', label: 'Record' }, { id: 'jobs', label: 'Jobs & pay' }, { id: 'creds', label: 'Credentials & fitness' }, { id: 'prefs', label: 'Preferences' }, { id: 'history', label: 'History' }]} />
      {tab === 'record' && (
        <div className="form-grid">
          <Field label="Name"><input disabled={!editable} value={e.name} onChange={(x) => setE({ ...e, name: x.target.value })} /></Field>
          <Field label="Worker type"><select disabled={!editable} value={e.type} onChange={(x) => setE({ ...e, type: x.target.value as Employee['type'] })}>{WORKER_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
          <Field label="Email"><input disabled={!editable} value={e.email} onChange={(x) => setE({ ...e, email: x.target.value })} /></Field>
          <Field label="Phone"><input disabled={!editable} value={e.phone} onChange={(x) => setE({ ...e, phone: x.target.value })} /></Field>
          <Field label="Hire date"><input disabled={!editable} type="date" value={e.hireDate} onChange={(x) => setE({ ...e, hireDate: x.target.value })} /></Field>
          <Field label="Seniority date" hint="Used for CBA bid ordering"><input disabled={!editable} type="date" value={e.seniorityDate} onChange={(x) => setE({ ...e, seniorityDate: x.target.value })} /></Field>
          <Field label="Supervisor"><select disabled={!editable} value={e.supervisorId ?? ''} onChange={(x) => setE({ ...e, supervisorId: x.target.value || undefined })}><option value="">—</option>{s.employees.filter((x) => x.role !== 'employee').map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
          <Field label="Status"><select disabled={!editable} value={e.status} onChange={(x) => setE({ ...e, status: x.target.value as EmpStatus, checklist: x.target.value === 'Offboarding' && e.status !== 'Offboarding' ? OFFBOARD.map((t) => ({ task: t, done: false })) : e.checklist })}>{['Active', 'Onboarding', 'Offboarding', 'Terminated'].map((t) => <option key={t}>{t}</option>)}</select></Field>
          <Field label="Badge / PIN"><input disabled value={`${e.badge} / ${e.pin}`} /></Field>
          <Field label="Entity"><select disabled={!editable} value={e.entityId} onChange={(x) => setE({ ...e, entityId: x.target.value })}>{s.entities.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
          {fields.map((c) => (
            <Field key={c.id} label={`${c.label} (custom)`}>
              {c.type === 'select' ? <select disabled={!editable} value={e.custom[c.id] ?? ''} onChange={(x) => setE({ ...e, custom: { ...e.custom, [c.id]: x.target.value } })}><option value="" />{c.options.map((o) => <option key={o}>{o}</option>)}</select>
                : c.type === 'checkbox' ? <Toggle disabled={!editable} checked={e.custom[c.id] === 'true'} onChange={(v) => setE({ ...e, custom: { ...e.custom, [c.id]: String(v) } })} />
                  : <input disabled={!editable} type={c.type === 'date' ? 'date' : 'text'} value={e.custom[c.id] ?? ''} onChange={(x) => setE({ ...e, custom: { ...e.custom, [c.id]: x.target.value } })} />}
            </Field>
          ))}
        </div>
      )}
      {tab === 'jobs' && (
        <>
          <table className="tbl">
            <thead><tr><th>Position</th><th>Department</th><th>Union</th><th>Pay rate</th><th>Primary</th><th /></tr></thead>
            <tbody>
              {e.assignments.map((a, i) => (
                <tr key={a.id}>
                  <td>{posById(s, a.positionId).name}</td>
                  <td>{deptById(s, posById(s, a.positionId).departmentId).name}</td>
                  <td className="small">{posById(s, a.positionId).union ?? '—'}</td>
                  <td><input disabled={!editable} type="number" step="0.05" value={a.payRate} style={{ width: 90 }} onChange={(x) => { const as = [...e.assignments]; as[i] = { ...a, payRate: Number(x.target.value) }; setE({ ...e, assignments: as }); }} /></td>
                  <td><input disabled={!editable} type="radio" checked={a.primary} onChange={() => setE({ ...e, assignments: e.assignments.map((y) => ({ ...y, primary: y.id === a.id })) })} /></td>
                  <td>{editable && <button className="link" onClick={() => setE({ ...e, assignments: e.assignments.filter((y) => y.id !== a.id) })}>remove</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {editable && (
            <Card title="Add assignment / transfer">
              <div className="row gap wrap">
                <select value={transfer.positionId} onChange={(x) => setTransfer({ ...transfer, positionId: x.target.value })}><option value="">Position…</option>{s.positions.map((p) => <option key={p.id} value={p.id}>{p.name} · {deptById(s, p.departmentId).name}</option>)}</select>
                <input type="number" placeholder="Rate" value={transfer.rate || ''} onChange={(x) => setTransfer({ ...transfer, rate: Number(x.target.value) })} style={{ width: 90 }} />
                <input type="date" value={transfer.effective} onChange={(x) => setTransfer({ ...transfer, effective: x.target.value })} />
                <button className="btn small" disabled={!transfer.positionId || !transfer.rate} onClick={() => setE({ ...e, assignments: [...e.assignments, { id: uid('as'), positionId: transfer.positionId, payRate: transfer.rate, primary: e.assignments.length === 0 }] })}>Add additional job</button>
                <button className="btn small primary" disabled={!transfer.positionId || !transfer.rate} onClick={() => {
                  act('Employee transferred', (d) => {
                    const x = d.employees.find((y) => y.id === e.id)!;
                    x.assignments = [{ id: uid('as'), positionId: transfer.positionId, payRate: transfer.rate, primary: true }, ...x.assignments.map((y) => ({ ...y, primary: false }))];
                    // future shifts in old position are released after effective date
                    d.shifts.filter((sh) => sh.employeeId === e.id && sh.date >= transfer.effective && sh.positionId !== transfer.positionId).forEach((sh) => { sh.employeeId = null; sh.status = 'open'; sh.openReason = `Transfer – ${e.name}`; });
                  }, { category: 'People', detail: `${e.name} → ${posById(s, transfer.positionId).name} effective ${transfer.effective}` });
                  toast('Transfer recorded. Shifts in the old position after the effective date were released.'); onClose();
                }}>Transfer (make primary)</button>
              </div>
            </Card>
          )}
        </>
      )}
      {tab === 'creds' && (
        <>
          <table className="tbl">
            <thead><tr><th>Credential</th><th>Number</th><th>Expires</th><th>Status</th><th /></tr></thead>
            <tbody>
              {e.credentials.map((c, i) => {
                const days = diffDays(today(), c.expires);
                return (
                  <tr key={i}>
                    <td>{c.name}</td><td className="small">{c.number}</td>
                    <td><input disabled={!editable} type="date" value={c.expires} onChange={(x) => { const cs = [...e.credentials]; cs[i] = { ...c, expires: x.target.value }; setE({ ...e, credentials: cs }); }} /></td>
                    <td>{days < 0 ? <Badge tone="red">Expired · blocks assignment</Badge> : days <= 30 ? <Badge tone="amber">{days} days</Badge> : <Badge tone="green">Current</Badge>}</td>
                    <td>{editable && <button className="link" onClick={() => { const cs = [...e.credentials]; cs[i] = { ...c, expires: addDays(today(), 730) }; setE({ ...e, credentials: cs }); }}>Record renewal (+2y)</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {editable && <button className="btn small" onClick={() => { const n = prompt('Credential name (e.g. ACLS, PALS, CDL)'); if (n) setE({ ...e, credentials: [...e.credentials, { name: n, number: `${n.slice(0, 3).toUpperCase()}-${Math.floor(Math.random() * 900000 + 100000)}`, expires: addDays(today(), 365) }] }); }}>+ Add credential</button>}
          <h4>Fitness-for-duty declarations</h4>
          <ul className="plain">{[...e.fitness].reverse().map((f, i) => <li key={i}>{f.date}: {f.fit ? <Badge tone="green">Fit</Badge> : <Badge tone="red">Not fit</Badge>} <span className="muted small">{f.note}</span></li>)}{e.fitness.length === 0 && <li className="muted">None on file</li>}</ul>
        </>
      )}
      {tab === 'prefs' && (
        <div className="form-grid">
          <Toggle checked={e.preferences.prefersNights} onChange={(v) => setE({ ...e, preferences: { ...e.preferences, prefersNights: v } })} label="Prefers night shifts" />
          <Field label="Unavailable days">
            <div className="chips">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => (
              <label key={d} className="chip-check"><input type="checkbox" checked={e.preferences.unavailableDays.includes(i)} onChange={(x) => setE({ ...e, preferences: { ...e.preferences, unavailableDays: x.target.checked ? [...e.preferences.unavailableDays, i] : e.preferences.unavailableDays.filter((y) => y !== i) } })} />{d}</label>
            ))}</div>
          </Field>
          <Field label="Language"><select value={e.language} onChange={(x) => setE({ ...e, language: x.target.value as 'en' })}><option value="en">English</option><option value="es">Español</option></select></Field>
          <div>
            <div className="field-label">Notification channels</div>
            <Toggle checked={e.notify.push} onChange={(v) => setE({ ...e, notify: { ...e.notify, push: v } })} label="Push" />
            <Toggle checked={e.notify.sms} onChange={(v) => setE({ ...e, notify: { ...e.notify, sms: v } })} label="SMS (call-outs & emergencies)" />
            <Toggle checked={e.notify.email} onChange={(v) => setE({ ...e, notify: { ...e.notify, email: v } })} label="Email" />
          </div>
          {can('admin') && (
            <Field label="System role"><select value={e.role} onChange={(x) => setE({ ...e, role: x.target.value as RoleKey })}>{Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          )}
        </div>
      )}
      {tab === 'history' && (
        <ul className="feed">{history.map((a) => <li key={a.id}><div><b>{a.action}</b> <span className="muted">{a.detail}</span><div className="muted small">{new Date(a.at).toLocaleString()} · {empById(s, a.actorId)?.name}</div></div></li>)}{history.length === 0 && <li className="muted">No history.</li>}</ul>
      )}
    </Modal>
  );
}

function NewHire({ onClose }: { onClose: () => void }) {
  const { s, act, toast } = useStore();
  const depts = useDepts();
  const [f, setF] = useState({ name: '', type: 'Full-time' as Employee['type'], positionId: s.positions.find((p) => depts.some((d) => d.id === p.departmentId))?.id ?? '', rate: 25, email: '', start: addDays(today(), 14) });
  return (
    <Modal title="New hire" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!f.name || !f.positionId} onClick={() => {
      act('New hire created', (d) => {
        const id = uid('e');
        const dept = posById(d, f.positionId).departmentId;
        d.employees.push({
          id, badge: `B${5000 + d.employees.length}`, pin: String(2000 + d.employees.length), name: f.name, email: f.email || `${f.name.toLowerCase().replace(/\s+/g, '.')}@riverbend.example`, phone: '', type: f.type, status: 'Onboarding',
          hireDate: f.start, seniorityDate: f.start, assignments: [{ id: uid('as'), positionId: f.positionId, payRate: f.rate, primary: true }], credentials: [],
          balances: { Vacation: 0, Sick: 0, Comp: 0, Parental: 0, FMLA: 0 }, accrual: { Vacation: 4, Sick: 3, Comp: 0, Parental: 0, FMLA: 0 },
          preferences: { prefersNights: false, unavailableDays: [] }, language: 'en', notify: { push: true, sms: true, email: true }, custom: {},
          checklist: ONBOARD.map((t) => ({ task: t, done: false })), fitness: [], role: 'employee', scopeDeptIds: [], entityId: deptById(d, dept).entityId,
          supervisorId: d.employees.find((x) => x.role !== 'employee' && x.scopeDeptIds.includes(dept))?.id,
        });
      }, { category: 'People', detail: f.name });
      toast(`${f.name} created with onboarding checklist`); onClose();
    }}>Create</button></>}>
      <div className="form-grid">
        <Field label="Full name"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Email"><input value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Worker type"><select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as Employee['type'] })}>{WORKER_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
        <Field label="Position"><select value={f.positionId} onChange={(e) => setF({ ...f, positionId: e.target.value })}>{s.positions.filter((p) => depts.some((d) => d.id === p.departmentId)).map((p) => <option key={p.id} value={p.id}>{p.name} · {deptById(s, p.departmentId).name}</option>)}</select></Field>
        <Field label="Pay rate ($/h)"><input type="number" value={f.rate} onChange={(e) => setF({ ...f, rate: Number(e.target.value) })} /></Field>
        <Field label="Start date"><input type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function OrgTree() {
  const { s } = useStore();
  const depts = useDepts();
  const [open, setOpen] = useState<string | null>(null);
  const entities = s.entities.filter((e) => depts.some((d) => d.entityId === e.id));
  return (
    <div className="org">
      {entities.map((en) => (
        <div key={en.id} className="org-entity">
          <div className="org-node entity">🏛 {en.name} <span className="muted">· {en.kind}</span></div>
          {Array.from(new Set(depts.filter((d) => d.entityId === en.id).map((d) => d.division))).map((div) => (
            <div key={div} className="org-children">
              <div className="org-node division">▸ {div}</div>
              <div className="org-children">
                {depts.filter((d) => d.entityId === en.id && d.division === div).map((d) => {
                  const mgr = s.employees.filter((e) => e.role !== 'employee' && e.scopeDeptIds.includes(d.id));
                  return (
                    <div key={d.id}>
                      <div className="org-node dept">▦ {d.name} <span className="muted small">· {d.costCenter} · GL {d.glAccount}</span> {mgr.map((m) => <Badge key={m.id} tone="purple">{m.name}</Badge>)}</div>
                      <div className="org-children">
                        {s.positions.filter((p) => p.departmentId === d.id).map((p) => {
                          const holders = s.employees.filter((e) => e.assignments.some((a) => a.positionId === p.id));
                          return (
                            <div key={p.id}>
                              <button className="org-node pos link" onClick={() => setOpen(open === p.id ? null : p.id)}>◦ {p.name} <span className="muted small">({holders.length}) {p.union && `· ${p.union}`}</span></button>
                              {open === p.id && <div className="org-people">{holders.map((h) => {
                                const a = h.assignments.find((x) => x.positionId === p.id)!;
                                return <span key={h.id} className="duty-chip"><Avatar name={h.name} size={18} /> {h.name} <span className="muted">${a.payRate.toFixed(2)}{a.primary ? '' : ' · secondary job'}</span></span>;
                              })}</div>}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ))}
      <p className="muted small">People with several job assignments (e.g. Rosa Delgado: CNA at 4 West and Pool Attendant at Aquatics) appear under each position, with a separate pay rate for each.</p>
    </div>
  );
}

function CredMatrix() {
  const { s, act, toast } = useStore();
  const staff = useStaff().filter((e) => e.assignments.length);
  const names = useMemo(() => Array.from(new Set(staff.flatMap((e) => e.credentials.map((c) => c.name)))).sort(), [staff]);
  const exp = expiringCredentials(s, 30).filter((c) => staff.includes(c.emp));
  return (
    <>
      <div className="toolbar">
        <span>{exp.length} expiring within 30 days or expired</span>
        <span className="spacer" />
        <button className="btn" disabled={!exp.length} onClick={() => { act('Renewal reminders sent', (d) => exp.forEach((c) => notify(d, [c.emp.id], 'cred', { cred: c.name, date: c.expires, days: c.days }, 'credential')), { category: 'Compliance', detail: `${exp.length} reminders` }); toast(`${exp.length} renewal reminders sent`); }}>Send renewal reminders</button>
      </div>
      <div className="table-scroll">
        <table className="tbl matrix">
          <thead><tr><th>Employee</th>{names.map((n) => <th key={n}>{n}</th>)}</tr></thead>
          <tbody>
            {staff.map((e) => (
              <tr key={e.id}>
                <td className="nowrap">{e.name}</td>
                {names.map((n) => {
                  const c = e.credentials.find((x) => x.name === n);
                  if (!c) return <td key={n} className="muted">—</td>;
                  const days = diffDays(today(), c.expires);
                  return <td key={n} className={days < 0 ? 'cell-red' : days <= 30 ? 'cell-amber' : days <= 90 ? 'cell-yellow' : 'cell-green'} title={c.number}>{c.expires}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">Checked when a shift is offered or assigned: an expired credential is a hard stop (see Rules). Reminders go out automatically 60/30/7 days before expiry.</p>
    </>
  );
}

function Lifecycle() {
  const { s, act, toast } = useStore();
  const staff = useStaff().filter((e) => e.status === 'Onboarding' || e.status === 'Offboarding');
  return (
    <div className="cards-list">
      {staff.length === 0 && <p className="muted">No one is onboarding or offboarding.</p>}
      {staff.map((e) => {
        const done = e.checklist.filter((c) => c.done).length;
        return (
          <Card key={e.id} title={<>{e.name} <Badge tone="amber">{e.status}</Badge></>} actions={<span className="muted">{done}/{e.checklist.length}</span>}>
            <div className="muted small">{e.assignments.map((a) => posById(s, a.positionId).name).join(', ')} · {deptById(s, primaryDeptId(s, e)).name} · start {e.hireDate}</div>
            <ul className="plain">
              {e.checklist.map((c, i) => (
                <li key={i}><label><input type="checkbox" checked={c.done} onChange={(x) => act('Checklist updated', (d) => { d.employees.find((y) => y.id === e.id)!.checklist[i].done = x.target.checked; }, { category: 'People', detail: `${e.name}: ${c.task}` })} /> {c.task}</label></li>
              ))}
            </ul>
            <button className="btn small primary" disabled={done < e.checklist.length} onClick={() => {
              act(e.status === 'Onboarding' ? 'Onboarding completed' : 'Offboarding completed', (d) => {
                const x = d.employees.find((y) => y.id === e.id)!;
                x.status = e.status === 'Onboarding' ? 'Active' : 'Terminated';
                if (x.status === 'Terminated') d.shifts.filter((sh) => sh.employeeId === x.id && sh.date >= today()).forEach((sh) => { sh.employeeId = null; sh.status = 'open'; sh.openReason = `Separation – ${x.name}`; });
                x.checklist = [];
              }, { category: 'People', detail: e.name });
              toast(e.status === 'Onboarding' ? `${e.name} is now Active and schedulable` : `${e.name} separated. Future shifts released and SCIM deprovision queued.`);
            }}>{e.status === 'Onboarding' ? 'Activate' : 'Complete separation'}</button>
          </Card>
        );
      })}
    </div>
  );
}
