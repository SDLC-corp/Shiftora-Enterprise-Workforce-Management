import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { Badge, Card, Field, Modal, PageHead, Tabs, Toggle, ViolationList } from '../components/ui';
import { currentRelease, evaluate, empById, posById } from '../lib/engine';
import { addDays, nowISO, today, uid } from '../lib/dates';
import {
  RULE_KIND_HAS_VALUE, RULE_KIND_LABEL, RULE_LAYERS, ROLE_LABEL, WORKER_TYPES,
  type Config, type CustomField, type Rule, type RuleKind, type RoleKey, type WorkflowTrigger,
} from '../types';

function diffSummary(a: Config, b: Config) {
  const out: string[] = [];
  const ra = new Map(a.rules.map((r) => [r.id, JSON.stringify(r)]));
  const rb = new Map(b.rules.map((r) => [r.id, JSON.stringify(r)]));
  for (const r of b.rules) if (!ra.has(r.id)) out.push(`+ rule "${r.name}"`); else if (ra.get(r.id) !== rb.get(r.id)) out.push(`~ rule "${r.name}"`);
  for (const r of a.rules) if (!rb.has(r.id)) out.push(`− rule "${r.name}"`);
  for (const k of Object.keys(b.pay) as (keyof Config['pay'])[]) if (JSON.stringify(a.pay[k]) !== JSON.stringify(b.pay[k])) out.push(`~ pay.${k}`);
  for (const w of b.workflows) { const o = a.workflows.find((x) => x.id === w.id); if (!o) out.push(`+ workflow "${w.name}"`); else if (JSON.stringify(o) !== JSON.stringify(w)) out.push(`~ workflow "${w.name}"`); }
  for (const f of b.customFields) { const o = a.customFields.find((x) => x.id === f.id); if (!o) out.push(`+ field "${f.label}"`); else if (JSON.stringify(o) !== JSON.stringify(f)) out.push(`~ field "${f.label}"`); }
  for (const f of a.customFields) if (!b.customFields.some((x) => x.id === f.id)) out.push(`− field "${f.label}"`);
  return out;
}

export default function RulesConfig() {
  const { s, act, can, me, toast } = useStore();
  const [tab, setTab] = useState<'rules' | 'pay' | 'workflows' | 'fields' | 'releases' | 'tester'>('rules');
  const [releasing, setReleasing] = useState(false);
  const prod = currentRelease(s);
  const diff = useMemo(() => diffSummary(prod.config, s.sandbox), [prod, s.sandbox]);
  const editable = can('rules.configure');
  const upd = (label: string, fn: (c: Config) => void) => act(label, (d) => fn(d.sandbox), { category: 'Config', detail: 'sandbox' });

  return (
    <div>
      <PageHead
        title="Rules & configuration"
        sub={<>No-code configuration. Edit in the <b>sandbox</b>, test it, then release with an effective date. Every release is versioned. Live: <Badge tone="green">v{prod.version}</Badge> effective {prod.effectiveDate}</>}
        actions={<>
          <Badge tone={diff.length ? 'amber' : 'gray'}>{diff.length} sandbox change{diff.length === 1 ? '' : 's'}</Badge>
          <button className="btn" onClick={() => act(s.environment === 'sandbox' ? 'Exited sandbox' : 'Entered sandbox', (d) => { d.environment = d.environment === 'sandbox' ? 'production' : 'sandbox'; }, { category: 'Config' })}>{s.environment === 'sandbox' ? 'Exit sandbox mode' : 'Test in sandbox mode'}</button>
          {editable && <button className="btn ghost" disabled={!diff.length} onClick={() => { if (confirm('Discard all sandbox changes?')) act('Sandbox reset to production', (d) => { d.sandbox = structuredClone(currentRelease(d).config); }, { category: 'Config' }); }}>Discard</button>}
          {editable && <button className="btn primary" disabled={!diff.length} onClick={() => setReleasing(true)}>Release…</button>}
        </>}
      />
      {!editable && <p className="note">Read-only: changing rules requires the <i>rules.configure</i> permission.</p>}
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'rules', label: 'Labor rules' }, { id: 'pay', label: 'Overtime & pay' }, { id: 'workflows', label: 'Approval workflows' }, { id: 'fields', label: 'Forms & fields' }, { id: 'tester', label: 'Rule tester' }, { id: 'releases', label: `Releases (${s.releases.length})` }]} />
      {tab === 'rules' && <RulesTab editable={editable} upd={upd} />}
      {tab === 'pay' && <PayTab editable={editable} upd={upd} />}
      {tab === 'workflows' && <WorkflowsTab editable={editable} upd={upd} />}
      {tab === 'fields' && <FieldsTab editable={editable} upd={upd} />}
      {tab === 'tester' && <Tester />}
      {tab === 'releases' && (
        <Card>
          <table className="tbl">
            <thead><tr><th>Version</th><th>Effective</th><th>Released</th><th>By</th><th>Note</th><th>Changes vs previous</th><th /></tr></thead>
            <tbody>
              {[...s.releases].sort((a, b) => b.version - a.version).map((r) => {
                const prev = s.releases.find((x) => x.version === r.version - 1);
                const ch = prev ? diffSummary(prev.config, r.config) : ['Initial'];
                return (
                  <tr key={r.version}>
                    <td>v{r.version} {r.version === prod.version && <Badge tone="green">live</Badge>}{r.effectiveDate > today() && <Badge tone="blue">scheduled</Badge>}</td>
                    <td>{r.effectiveDate}</td><td>{new Date(r.releasedAt).toLocaleString()}</td><td>{empById(s, r.by)?.name}</td><td>{r.note}</td>
                    <td className="small">{ch.slice(0, 4).join(', ')}{ch.length > 4 && ` +${ch.length - 4}`}</td>
                    <td>{editable && r.version !== prod.version && <button className="btn tiny ghost" onClick={() => act(`Rolled back to v${r.version}`, (d) => {
                      d.releases.push({ version: d.releases.length + 1, effectiveDate: today(), releasedAt: nowISO(), by: me.id, note: `Rollback to v${r.version}`, config: structuredClone(r.config) });
                      d.sandbox = structuredClone(r.config);
                    }, { category: 'Config' })}>Roll back to this</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
      {releasing && <ReleaseModal diff={diff} onClose={() => setReleasing(false)} onDone={() => { setReleasing(false); toast('Configuration released'); }} />}
    </div>
  );
}

type UpdFn = (label: string, fn: (c: Config) => void) => void;

function RulesTab({ editable, upd }: { editable: boolean; upd: UpdFn }) {
  const { s } = useStore();
  const cfg = s.sandbox;
  const set = (id: string, patch: Partial<Rule>) => upd('Rule edited', (c) => { Object.assign(c.rules.find((r) => r.id === id)!, patch); });
  const [newKind, setNewKind] = useState<RuleKind>('maxWeeklyHours');
  return (
    <>
      {RULE_LAYERS.map((layer) => (
        <Card key={layer} title={<>{layer} <span className="muted small">layer</span></>}>
          <table className="tbl rules">
            <thead><tr><th>On</th><th>Rule</th><th>Check</th><th>Value</th><th>Applies to</th><th>Outcome</th><th /></tr></thead>
            <tbody>
              {cfg.rules.filter((r) => r.layer === layer).map((r) => (
                <tr key={r.id} className={r.enabled ? '' : 'muted'}>
                  <td><Toggle disabled={!editable} checked={r.enabled} onChange={(v) => set(r.id, { enabled: v })} /></td>
                  <td><input disabled={!editable} value={r.name} onChange={(e) => set(r.id, { name: e.target.value })} />{r.citation && <div className="muted small">{r.citation}</div>}</td>
                  <td className="small">{RULE_KIND_LABEL[r.kind]}</td>
                  <td>{RULE_KIND_HAS_VALUE[r.kind] ? <input disabled={!editable} type="number" value={r.value ?? 0} onChange={(e) => set(r.id, { value: Number(e.target.value) })} style={{ width: 70 }} /> : '—'}</td>
                  <td>
                    <select disabled={!editable} value={r.departmentId ?? ''} onChange={(e) => set(r.id, { departmentId: e.target.value || undefined })}><option value="">All departments</option>{s.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
                    <select disabled={!editable} value={r.workerType ?? ''} onChange={(e) => set(r.id, { workerType: (e.target.value || undefined) as Rule['workerType'] })}><option value="">All worker types</option>{WORKER_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
                  </td>
                  <td>
                    <select disabled={!editable} value={r.severity} className={r.severity === 'block' ? 'sel-red' : 'sel-amber'} onChange={(e) => set(r.id, { severity: e.target.value as Rule['severity'] })}><option value="warn">Warning</option><option value="block">Hard stop</option></select>
                  </td>
                  <td>{editable && <button className="link" onClick={() => upd('Rule removed', (c) => { c.rules = c.rules.filter((x) => x.id !== r.id); })}>remove</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {editable && (
            <div className="row gap">
              <select value={newKind} onChange={(e) => setNewKind(e.target.value as RuleKind)}>{(Object.keys(RULE_KIND_LABEL) as RuleKind[]).map((k) => <option key={k} value={k}>{RULE_KIND_LABEL[k]}</option>)}</select>
              <button className="btn small" onClick={() => upd('Rule added', (c) => { c.rules.push({ id: uid('r'), name: `New ${RULE_KIND_LABEL[newKind].toLowerCase()}`, layer, kind: newKind, value: RULE_KIND_HAS_VALUE[newKind] ? 10 : undefined, severity: 'warn', enabled: true }); })}>+ Add {layer} rule</button>
            </div>
          )}
        </Card>
      ))}
      <p className="muted small">Layers are evaluated together. The most specific scope (department or worker type) narrows where a rule applies. Every override of a hard stop is logged and sent for compliance review.</p>
    </>
  );
}

function PayTab({ editable, upd }: { editable: boolean; upd: UpdFn }) {
  const { s } = useStore();
  const p = s.sandbox.pay;
  const num = (label: string, val: number, fn: (c: Config, v: number) => void, step = 1) => (
    <Field label={label}><input disabled={!editable} type="number" step={step} value={val} onChange={(e) => upd(`Pay rule: ${label}`, (c) => fn(c, Number(e.target.value)))} /></Field>
  );
  const [hol, setHol] = useState({ date: addDays(today(), 30), name: '' });
  return (
    <div className="grid2">
      <Card title="Overtime">
        <div className="form-grid">
          <Field label="Daily OT after (h)"><div className="row gap-s"><input disabled={!editable || p.dailyOT == null} type="number" value={p.dailyOT ?? ''} onChange={(e) => upd('Daily OT', (c) => { c.pay.dailyOT = Number(e.target.value); })} /><Toggle disabled={!editable} checked={p.dailyOT != null} onChange={(v) => upd('Daily OT toggled', (c) => { c.pay.dailyOT = v ? 8 : null; })} /></div></Field>
          <Field label="Daily DT after (h)"><div className="row gap-s"><input disabled={!editable || p.dailyDT == null} type="number" value={p.dailyDT ?? ''} onChange={(e) => upd('Daily DT', (c) => { c.pay.dailyDT = Number(e.target.value); })} /><Toggle disabled={!editable} checked={p.dailyDT != null} onChange={(v) => upd('Daily DT toggled', (c) => { c.pay.dailyDT = v ? 12 : null; })} /></div></Field>
          {num('Weekly OT after (h)', p.weeklyOT, (c, v) => { c.pay.weeklyOT = v; })}
          {num('OT multiplier', p.otMultiplier, (c, v) => { c.pay.otMultiplier = v; }, 0.25)}
          {num('DT multiplier', p.dtMultiplier, (c, v) => { c.pay.dtMultiplier = v; }, 0.25)}
          {num('Grace period (min)', p.graceMinutes, (c, v) => { c.pay.graceMinutes = v; })}
          {num('Punch rounding (min, 0 = exact)', p.roundingMinutes, (c, v) => { c.pay.roundingMinutes = v; })}
        </div>
        <h4>FLSA §7(k) work period (public safety)</h4>
        <Toggle disabled={!editable} checked={p.flsa7k.enabled} onChange={(v) => upd('7(k) toggled', (c) => { c.pay.flsa7k.enabled = v; })} label="Use 7(k) work period" />
        <div className="form-grid">
          {num('Period (days)', p.flsa7k.periodDays, (c, v) => { c.pay.flsa7k.periodDays = v; })}
          {num('OT threshold for period (h)', p.flsa7k.threshold, (c, v) => { c.pay.flsa7k.threshold = v; })}
        </div>
        <div className="chips">{s.departments.map((d) => <label key={d.id} className="chip-check"><input disabled={!editable} type="checkbox" checked={p.flsa7k.departmentIds.includes(d.id)} onChange={(e) => upd('7(k) departments', (c) => { c.pay.flsa7k.departmentIds = e.target.checked ? [...c.pay.flsa7k.departmentIds, d.id] : c.pay.flsa7k.departmentIds.filter((x) => x !== d.id); })} />{d.name}</label>)}</div>
        <p className="muted small">Weekly views pro-rate the threshold: {Math.round((p.flsa7k.threshold * 7 / p.flsa7k.periodDays) * 10) / 10} h/week.</p>
      </Card>
      <Card title="Differentials, premiums & holidays">
        <div className="form-grid">
          <Field label="Night diff window"><div className="row gap-s"><input disabled={!editable} type="time" value={p.nightDiff.start} onChange={(e) => upd('Night diff', (c) => { c.pay.nightDiff.start = e.target.value; })} /><input disabled={!editable} type="time" value={p.nightDiff.end} onChange={(e) => upd('Night diff', (c) => { c.pay.nightDiff.end = e.target.value; })} /></div></Field>
          {num('Night diff $/h', p.nightDiff.perHour, (c, v) => { c.pay.nightDiff.perHour = v; }, 0.25)}
          {num('Weekend diff $/h', p.weekendDiff, (c, v) => { c.pay.weekendDiff = v; }, 0.25)}
          {num('Holiday multiplier', p.holidayMultiplier, (c, v) => { c.pay.holidayMultiplier = v; }, 0.25)}
        </div>
        <h4>Premiums</h4>
        <table className="tbl"><tbody>{p.premiums.map((pr, i) => (
          <tr key={pr.code}><td><code>{pr.code}</code></td><td><input disabled={!editable} value={pr.name} onChange={(e) => upd('Premium', (c) => { c.pay.premiums[i].name = e.target.value; })} /></td><td><input disabled={!editable} type="number" step={0.25} value={pr.perHour} style={{ width: 80 }} onChange={(e) => upd('Premium', (c) => { c.pay.premiums[i].perHour = Number(e.target.value); })} /> $/h</td></tr>
        ))}</tbody></table>
        <h4>Holidays</h4>
        <ul className="plain">{p.holidays.map((h, i) => <li key={i}>{h.date} · {h.name} {editable && <button className="link" onClick={() => upd('Holiday removed', (c) => { c.pay.holidays.splice(i, 1); })}>remove</button>}</li>)}</ul>
        {editable && <div className="row gap"><input type="date" value={hol.date} onChange={(e) => setHol({ ...hol, date: e.target.value })} /><input placeholder="Name" value={hol.name} onChange={(e) => setHol({ ...hol, name: e.target.value })} /><button className="btn small" disabled={!hol.name} onClick={() => { upd('Holiday added', (c) => { c.pay.holidays.push({ ...hol }); }); setHol({ ...hol, name: '' }); }}>Add</button></div>}
      </Card>
    </div>
  );
}

function WorkflowsTab({ editable, upd }: { editable: boolean; upd: UpdFn }) {
  const { s } = useStore();
  const wfs = s.sandbox.workflows;
  return (
    <div className="cards-list">
      {wfs.map((w, wi) => (
        <Card key={w.id} title={<><input disabled={!editable} className="title-input" value={w.name} onChange={(e) => upd('Workflow renamed', (c) => { c.workflows[wi].name = e.target.value; })} /></>} actions={<Toggle disabled={!editable} checked={w.enabled} onChange={(v) => upd('Workflow toggled', (c) => { c.workflows[wi].enabled = v; })} label={w.enabled ? 'Enabled' : 'Disabled'} />}>
          <div className="form-grid">
            <Field label="Trigger"><select disabled={!editable} value={w.trigger} onChange={(e) => upd('Workflow trigger', (c) => { c.workflows[wi].trigger = e.target.value as WorkflowTrigger; })}>{['overtime', 'leave', 'swap', 'override', 'forecast'].map((t) => <option key={t}>{t}</option>)}</select></Field>
            <Field label="Condition"><input disabled={!editable} value={w.condition} onChange={(e) => upd('Workflow condition', (c) => { c.workflows[wi].condition = e.target.value; })} /></Field>
          </div>
          <div className="flow">
            <span className="flow-node start">Request</span>
            {w.steps.map((st, si) => (
              <span key={si} className="flow-step">
                <span className="arrow">→</span>
                <span className="flow-node">
                  <input disabled={!editable} value={st.label} onChange={(e) => upd('Step label', (c) => { c.workflows[wi].steps[si].label = e.target.value; })} />
                  <select disabled={!editable} value={st.role} onChange={(e) => upd('Step role', (c) => { c.workflows[wi].steps[si].role = e.target.value as RoleKey; })}>{(Object.keys(ROLE_LABEL) as RoleKey[]).filter((r) => r !== 'employee').map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
                  {editable && <button className="link small" onClick={() => upd('Step removed', (c) => { c.workflows[wi].steps.splice(si, 1); })}>✕</button>}
                </span>
              </span>
            ))}
            <span className="arrow">→</span><span className="flow-node end">Applied</span>
            {editable && <button className="btn tiny" onClick={() => upd('Step added', (c) => { c.workflows[wi].steps.push({ role: 'supervisor', label: 'New step' }); })}>+ step</button>}
          </div>
        </Card>
      ))}
      {editable && <button className="btn" onClick={() => upd('Workflow added', (c) => { c.workflows.push({ id: uid('wf'), name: 'New workflow', trigger: 'overtime', condition: '', steps: [{ role: 'supervisor', label: 'Supervisor approval' }], enabled: false }); })}>+ New workflow</button>}
    </div>
  );
}

function FieldsTab({ editable, upd }: { editable: boolean; upd: UpdFn }) {
  const { s } = useStore();
  const [f, setF] = useState<CustomField>({ id: '', target: 'employee', label: '', type: 'text', options: [], required: false });
  return (
    <Card title="Custom fields on forms">
      <table className="tbl">
        <thead><tr><th>Form</th><th>Label</th><th>Type</th><th>Options</th><th>Required</th><th /></tr></thead>
        <tbody>{s.sandbox.customFields.map((c, i) => (
          <tr key={c.id}><td>{c.target === 'employee' ? 'Employee record' : 'Leave request'}</td><td>{c.label}</td><td>{c.type}</td><td className="small">{c.options.join(', ')}</td>
            <td><Toggle disabled={!editable} checked={c.required} onChange={(v) => upd('Field required', (cf) => { cf.customFields[i].required = v; })} /></td>
            <td>{editable && <button className="link" onClick={() => upd('Field removed', (cf) => { cf.customFields.splice(i, 1); })}>remove</button>}</td></tr>
        ))}</tbody>
      </table>
      {editable && (
        <div className="row gap wrap">
          <select value={f.target} onChange={(e) => setF({ ...f, target: e.target.value as 'employee' })}><option value="employee">Employee record</option><option value="leave">Leave request</option></select>
          <input placeholder="Label" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} />
          <select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as 'text' })}><option>text</option><option>select</option><option>date</option><option>checkbox</option></select>
          {f.type === 'select' && <input placeholder="Options, comma-separated" value={f.options.join(',')} onChange={(e) => setF({ ...f, options: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />}
          <Toggle checked={f.required} onChange={(v) => setF({ ...f, required: v })} label="Required" />
          <button className="btn small" disabled={!f.label} onClick={() => { upd('Field added', (c) => { c.customFields.push({ ...f, id: uid('cf') }); }); setF({ ...f, label: '', options: [] }); }}>Add field</button>
        </div>
      )}
      <p className="muted small">Fields appear on the employee profile and leave request forms once released.</p>
    </Card>
  );
}

function Tester() {
  const { s } = useStore();
  const future = s.shifts.filter((x) => x.employeeId && x.date >= today()).slice(0, 300);
  const [shiftId, setShiftId] = useState(future[0]?.id ?? '');
  const [empId, setEmpId] = useState('');
  const sh = s.shifts.find((x) => x.id === shiftId);
  const who = empId || sh?.employeeId || '';
  const prod = currentRelease(s).config;
  return (
    <Card title="Rule tester: compare sandbox vs production">
      <div className="form-grid">
        <Field label="Shift"><select value={shiftId} onChange={(e) => setShiftId(e.target.value)}>{future.map((x) => <option key={x.id} value={x.id}>{x.date} {x.start}–{x.end} · {posById(s, x.positionId).name} · {empById(s, x.employeeId)?.name}</option>)}</select></Field>
        <Field label="Employee (optional override)"><select value={empId} onChange={(e) => setEmpId(e.target.value)}><option value="">As scheduled</option>{s.employees.filter((e) => e.assignments.length).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></Field>
      </div>
      {sh && who && (
        <div className="grid2">
          <div><h4>Production (v{currentRelease(s).version})</h4><ViolationList v={evaluate(s, prod, sh, who)} /></div>
          <div><h4>Sandbox</h4><ViolationList v={evaluate(s, s.sandbox, sh, who)} /></div>
        </div>
      )}
    </Card>
  );
}

function ReleaseModal({ diff, onClose, onDone }: { diff: string[]; onClose: () => void; onDone: () => void }) {
  const { s, act, me } = useStore();
  const [eff, setEff] = useState(addDays(today(), 1));
  const [note, setNote] = useState('');
  return (
    <Modal title={`Release v${s.releases.length + 1}`} onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!note} onClick={() => {
      act(`Configuration v${s.releases.length + 1} released`, (d) => {
        d.releases.push({ version: d.releases.length + 1, effectiveDate: eff, releasedAt: nowISO(), by: me.id, note, config: structuredClone(d.sandbox) });
      }, { category: 'Config', detail: `${note} · effective ${eff}` });
      onDone();
    }}>Release</button></>}>
      <ul className="plain small">{diff.map((x, i) => <li key={i}><code>{x}</code></li>)}</ul>
      <div className="form-grid">
        <Field label="Effective date" hint="Rules apply from this date. Earlier dates keep the prior version."><input type="date" value={eff} onChange={(e) => setEff(e.target.value)} /></Field>
        <Field label="Release note (required)"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. MOU 2027: double time after 16h" /></Field>
      </div>
    </Modal>
  );
}
