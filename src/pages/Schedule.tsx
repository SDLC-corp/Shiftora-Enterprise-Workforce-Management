import { useMemo, useState, type DragEvent } from 'react';
import { useStore } from '../store';
import { useDepts } from '../lib/hooks';
import type { Shift } from '../types';
import { Badge, Card, Field, Modal, PageHead, ViolationList, Avatar, Empty } from '../components/ui';
import { ShiftEditor, TEMPLATES, newShift } from '../components/ShiftEditor';
import {
  coverage, eligiblePool, evaluate, hasBlock, hoursInWeek, otThresholdWeekly, posById, deptById, empById,
} from '../lib/engine';
import { addDays, fmtDow, fmtShort, nowISO, round1, today, uid, weekDays, weekStartOf, diffDays } from '../lib/dates';
import { notify, shiftVars, startApproval } from '../lib/actions';

const qsDept = () => new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('dept');

export default function Schedule() {
  const { s, cfg, act, can, me, toast } = useStore();
  const depts = useDepts();
  const [deptId, setDeptId] = useState(() => qsDept() ?? depts[0]?.id ?? '');
  const [ws, setWs] = useState(weekStartOf(today()));
  const [editing, setEditing] = useState<Shift | null>(null);
  const [modal, setModal] = useState<'' | 'ai' | 'rotation' | 'versions' | 'publish'>('');
  const [dragId, setDragId] = useState<string | null>(null);
  const dept = depts.find((d) => d.id === deptId) ?? depts[0];
  const days = weekDays(ws);
  const canEdit = can('schedule.edit');

  const deptShifts = useMemo(
    () => (dept ? s.shifts.filter((sh) => posById(s, sh.positionId).departmentId === dept.id && sh.date >= ws && sh.date < addDays(ws, 7)) : []),
    [s, dept, ws],
  );

  if (!dept) return <Empty>No departments in your scope.</Empty>;

  const posIds = new Set(s.positions.filter((p) => p.departmentId === dept.id).map((p) => p.id));
  const staff = s.employees.filter(
    (e) => e.status !== 'Terminated' && (e.assignments.some((a) => posIds.has(a.positionId)) || deptShifts.some((sh) => sh.employeeId === e.id)),
  );
  const viol = new Map(deptShifts.filter((x) => x.employeeId).map((x) => [x.id, evaluate(s, cfg, x, x.employeeId!)]));
  const conflicts = deptShifts.filter((x) => (viol.get(x.id) ?? []).length > 0);
  const open = deptShifts.filter((x) => !x.employeeId);
  const versions = s.scheduleVersions.filter((v) => v.departmentId === dept.id && v.weekStart === ws).sort((a, b) => b.version - a.version);
  const latest = versions[0];
  const sig = (arr: Shift[]) => JSON.stringify(arr.map((x) => [x.id, x.date, x.start, x.end, x.employeeId, x.positionId]).sort());
  const dirty = !latest || sig(latest.shifts) !== sig(deptShifts);
  const defaultTpl = dept.kind === 'Fire/EMS' ? TEMPLATES[5] : dept.kind === 'Parks' ? TEMPLATES[6] : TEMPLATES[0];

  const onDrop = (e: DragEvent, empId: string | null, date: string) => {
    e.preventDefault();
    const id = dragId ?? e.dataTransfer.getData('text/plain');
    setDragId(null);
    const sh = s.shifts.find((x) => x.id === id);
    if (!sh || !canEdit) return;
    const moved: Shift = { ...sh, date, employeeId: empId };
    if (empId) {
      const emp = empById(s, empId)!;
      if (!emp.assignments.some((a) => a.positionId === sh.positionId)) {
        const alt = emp.assignments.find((a) => posIds.has(a.positionId));
        if (alt) moved.positionId = alt.positionId;
      }
      const v = evaluate(s, cfg, moved, empId);
      if (v.length) { setEditing(moved); return; } // review warnings / override in editor
    }
    act('Shift moved (drag & drop)', (d) => {
      const x = d.shifts.find((y) => y.id === id)!;
      const prevEmp = x.employeeId;
      Object.assign(x, moved, { status: empId ? 'scheduled' : 'open', openReason: empId ? x.openReason : 'Unassigned by manager' });
      if (prevEmp && prevEmp !== empId) notify(d, [prevEmp], 'removed', shiftVars(d, sh), 'schedule');
      if (empId) notify(d, [empId], 'changed', shiftVars(d, x), 'schedule', ['calendar']);
    }, { category: 'Schedule', detail: `${sh.date} → ${date}` });
  };

  const cellShifts = (empId: string | null, date: string) => deptShifts.filter((x) => x.employeeId === empId && x.date === date);
  const elsewhere = (empId: string, date: string) =>
    s.shifts.filter((x) => x.employeeId === empId && x.date === date && posById(s, x.positionId).departmentId !== dept.id);

  const chip = (sh: Shift) => {
    const v = viol.get(sh.id) ?? [];
    const tone = hasBlock(v) ? 'block' : v.length ? 'warn' : '';
    return (
      <div
        key={sh.id}
        className={`shift-chip ${tone} ${sh.employeeId ? '' : 'open'} ${sh.status === 'offered' ? 'offered' : ''}`}
        draggable={canEdit}
        onDragStart={(e) => { setDragId(sh.id); e.dataTransfer.setData('text/plain', sh.id); }}
        onClick={() => setEditing(sh)}
        title={v.map((x) => `${x.severity.toUpperCase()}: ${x.rule} – ${x.message}`).join('\n') || 'No rule issues'}
      >
        <b>{posById(s, sh.positionId).name}</b> {sh.start}–{sh.end}
        {sh.premiums.length > 0 && <span className="prem">{sh.premiums.join(' ')}</span>}
        {sh.override && <span title="Override on record">⚑</span>}
        {!sh.employeeId && <div className="small">{sh.status === 'offered' ? `Offered · ${sh.bids.length} bids` : 'Open'}</div>}
      </div>
    );
  };

  return (
    <div>
      <PageHead
        title="Schedule"
        sub={<>{dept.name} · {dept.division} · ordering: {dept.orderingMode} {dirty ? <Badge tone="amber">Unpublished changes</Badge> : <Badge tone="green">Published v{latest?.version}</Badge>}</>}
        actions={
          <>
            <select value={dept.id} onChange={(e) => setDeptId(e.target.value)}>{depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
            <div className="btn-group">
              <button className="btn" onClick={() => setWs(addDays(ws, -7))}>‹</button>
              <button className="btn" onClick={() => setWs(weekStartOf(today()))}>This week</button>
              <button className="btn" onClick={() => setWs(addDays(ws, 7))}>›</button>
            </div>
          </>
        }
      />
      <div className="toolbar">
        <span className="muted">Week of <b>{fmtShort(ws)}</b> – {fmtShort(addDays(ws, 6))}</span>
        <span className="spacer" />
        {canEdit && <button className="btn" onClick={() => setEditing({ ...newShift(days[0], s.positions.find((p) => posIds.has(p.id))!.id, defaultTpl.start, defaultTpl.end) })}>+ Shift</button>}
        {canEdit && <button className="btn" onClick={() => setModal('rotation')}>⟳ Rotation pattern</button>}
        {canEdit && <button className="btn" onClick={() => setModal('ai')} disabled={!open.length}>✦ AI draft ({open.length} open)</button>}
        {canEdit && <button className="btn" onClick={() => {
          const prev = s.shifts.filter((x) => posIds.has(x.positionId) && x.date >= addDays(ws, -7) && x.date < ws);
          act('Copied previous week', (d) => {
            for (const x of prev) d.shifts.push({ ...x, id: uid('sh'), date: addDays(x.date, 7), bids: [], status: x.employeeId ? 'scheduled' : 'open', override: undefined, otApproved: undefined });
          }, { category: 'Schedule', detail: `${prev.length} shifts → week of ${ws}` });
          toast(`${prev.length} shifts copied from previous week`);
        }}>⧉ Copy last week</button>}
        <button className="btn" onClick={() => setModal('versions')}>History ({versions.length})</button>
        {can('schedule.publish') && <button className="btn primary" disabled={!dirty} onClick={() => setModal('publish')}>Publish</button>}
      </div>

      <div className="sched-wrap">
        <table className="sched">
          <thead>
            <tr>
              <th className="emp-col">Employee</th>
              {days.map((d) => (
                <th key={d} className={d === today() ? 'today' : ''}>
                  {fmtDow(d)} <span className="muted">{fmtShort(d)}</span>
                  {s.departments.find((x) => x.id === dept.id)!.events.filter((e) => e.date === d).map((e) => <div key={e.label} className="event-tag">★ {e.label}</div>)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="open-row">
              <td className="emp-col"><b>Open / unassigned</b><div className="muted small">Drop here to release</div></td>
              {days.map((d) => (
                <td key={d} onDragOver={(e) => e.preventDefault()} onDrop={(e) => onDrop(e, null, d)}>
                  {cellShifts(null, d).map(chip)}
                </td>
              ))}
            </tr>
            {staff.map((e) => {
              const h = hoursInWeek(s, e.id, ws);
              const thr = otThresholdWeekly(cfg, dept.id);
              return (
                <tr key={e.id}>
                  <td className="emp-col">
                    <div className="row gap-s"><Avatar name={e.name} size={24} /><div><b>{e.name}</b><div className="muted small">{e.type} · <span className={h > thr ? 'err-text' : ''}>{round1(h)} h</span>{e.preferences.prefersNights ? ' · ☾' : ''}</div></div></div>
                  </td>
                  {days.map((d) => {
                    const lv = s.leaves.find((l) => l.employeeId === e.id && l.status === 'approved' && d >= l.start && d <= l.end);
                    return (
                      <td
                        key={d}
                        className={`${lv ? 'on-leave' : ''} ${e.preferences.unavailableDays.includes((new Date(d + 'T12:00').getDay() + 6) % 7) ? 'unavail' : ''}`}
                        onDragOver={(ev) => ev.preventDefault()}
                        onDrop={(ev) => onDrop(ev, e.id, d)}
                        onDoubleClick={() => {
                          if (!canEdit) return;
                          const a = e.assignments.find((x) => posIds.has(x.positionId));
                          if (a) setEditing({ ...newShift(d, a.positionId, defaultTpl.start, defaultTpl.end), employeeId: e.id, status: 'scheduled' });
                        }}
                      >
                        {lv && <div className="leave-tag">{lv.type}</div>}
                        {cellShifts(e.id, d).map(chip)}
                        {elsewhere(e.id, d).map((x) => <div key={x.id} className="shift-chip ext" title="Scheduled in another department">{deptById(s, posById(s, x.positionId).departmentId).name.split(' ').slice(0, 2).join(' ')} {x.start}</div>)}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td className="emp-col"><b>Coverage</b><div className="muted small">min day {dept.minStaff.day} · night {dept.minStaff.night}</div></td>
              {days.map((d) => {
                const c = coverage(s, dept.id, d);
                return (
                  <td key={d} className={c.ok ? 'cov-ok' : 'cov-bad'}>
                    ☀ {c.day}/{c.minDay}{dept.minStaff.night > 0 && <> · ☾ {c.night}/{c.minNight}</>}
                    {(c.openDay + c.openNight) > 0 && <div className="small">{c.openDay + c.openNight} open</div>}
                  </td>
                );
              })}
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="muted small">Drag shifts between people and days · double-click a cell to add · ☾ prefers nights · hatched = declared unavailable · rule checks run as you build.</p>

      <Card title={<>Conflicts & rule flags <Badge tone={conflicts.length ? 'amber' : 'green'}>{conflicts.length}</Badge></>}>
        {conflicts.length === 0 ? <p className="muted">No conflicts this week.</p> : (
          <div className="conflicts">
            {conflicts.map((x) => (
              <div key={x.id} className="conflict" onClick={() => setEditing(x)}>
                <div><b>{empById(s, x.employeeId)?.name}</b> · {fmtShort(x.date)} {x.start}–{x.end} · {posById(s, x.positionId).name}</div>
                <ViolationList v={viol.get(x.id)!} compact />
              </div>
            ))}
          </div>
        )}
      </Card>

      {editing && <ShiftEditor shift={editing} deptId={dept.id} onClose={() => setEditing(null)} />}
      {modal === 'ai' && <AIDraft deptId={dept.id} shifts={open} onClose={() => setModal('')} />}
      {modal === 'rotation' && <RotationGen deptId={dept.id} ws={ws} onClose={() => setModal('')} />}
      {modal === 'versions' && (
        <Modal title={`Version history · ${dept.name} · week of ${fmtShort(ws)}`} onClose={() => setModal('')}>
          {versions.length === 0 && <p className="muted">Not yet published.</p>}
          <table className="tbl">
            <thead><tr><th>Version</th><th>Published</th><th>By</th><th>Shifts</th><th>Note</th><th /></tr></thead>
            <tbody>
              {versions.map((v) => (
                <tr key={v.id}>
                  <td>v{v.version}</td><td>{new Date(v.at).toLocaleString()}</td><td>{empById(s, v.by)?.name}</td><td>{v.shifts.length}</td><td>{v.note}</td>
                  <td>{canEdit && <button className="btn tiny" onClick={() => {
                    act(`Restored schedule v${v.version}`, (d) => {
                      d.shifts = d.shifts.filter((x) => !(posById(d, x.positionId).departmentId === dept.id && x.date >= ws && x.date < addDays(ws, 7)));
                      d.shifts.push(...structuredClone(v.shifts));
                    }, { category: 'Schedule', detail: `${dept.name} week of ${ws}` });
                    toast(`Restored v${v.version}`); setModal('');
                  }}>Restore</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted small">Every publish stores a full snapshot. All edits are also in the audit trail.</p>
        </Modal>
      )}
      {modal === 'publish' && <PublishModal deptId={dept.id} ws={ws} shifts={deptShifts} conflicts={conflicts.length} open={open.length} nextVersion={(latest?.version ?? 0) + 1} onClose={() => setModal('')} />}
    </div>
  );

  function PublishModal({ deptId, ws, shifts, conflicts, open, nextVersion, onClose }: { deptId: string; ws: string; shifts: Shift[]; conflicts: number; open: number; nextVersion: number; onClose: () => void }) {
    const [note, setNote] = useState('');
    const people = Array.from(new Set(shifts.filter((x) => x.employeeId).map((x) => x.employeeId!)));
    return (
      <Modal title={`Publish v${nextVersion}`} onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={() => {
        act(`Schedule published v${nextVersion}`, (d) => {
          d.scheduleVersions.push({ id: uid('sv'), weekStart: ws, departmentId: deptId, version: nextVersion, at: nowISO(), by: me.id, note: note || 'Published', shifts: structuredClone(shifts) });
          for (const p of people) notify(d, [p], 'published', { dept: deptById(d, deptId).name, date: fmtShort(ws), count: shifts.filter((x) => x.employeeId === p).length }, 'schedule', ['calendar', 'teams']);
        }, { category: 'Schedule', detail: `${deptById(s, deptId).name} week of ${ws}` });
        toast(`Published · ${people.length} employees notified (push, email, calendar sync)`);
        onClose();
      }}>Publish & notify {people.length}</button></>}>
        <ul className="checklist">
          <li className={conflicts ? 'warn' : 'ok'}>{conflicts ? `${conflicts} shifts have rule flags` : 'No rule flags'}</li>
          <li className={open ? 'warn' : 'ok'}>{open ? `${open} shifts still open` : 'All shifts filled'}</li>
          <li className="ok">{shifts.length} shifts · {people.length} employees</li>
        </ul>
        <Field label="Version note"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Added float coverage for surgery block" /></Field>
      </Modal>
    );
  }
}

function AIDraft({ deptId, shifts, onClose }: { deptId: string; shifts: Shift[]; onClose: () => void }) {
  const { s, cfg, act, me, toast } = useStore();
  const proposal = useMemo(() => {
    let sim = structuredClone(s);
    const out: { shift: Shift; empId: string | null; reason: string; warnings: number }[] = [];
    for (const sh of [...shifts].sort((a, b) => a.date.localeCompare(b.date))) {
      const pool = eligiblePool(sim, cfg, sh).filter((c) => !hasBlock(c.violations));
      // prefer candidates without OT, then by ordering mode rank
      const best = [...pool].sort((a, b) => {
        const ao = a.violations.some((v) => v.ruleId === 'r-ot') ? 1 : 0;
        const bo = b.violations.some((v) => v.ruleId === 'r-ot') ? 1 : 0;
        return ao - bo || a.violations.length - b.violations.length || a.rank - b.rank;
      })[0];
      if (best) {
        out.push({ shift: sh, empId: best.emp.id, warnings: best.violations.length, reason: `${best.reason}; ${round1(best.weekHours)} h this week${best.violations.length ? `; ${best.violations.map((v) => v.rule).join(', ')}` : '; no rule issues'}` });
        sim = { ...sim, shifts: sim.shifts.map((x) => (x.id === sh.id ? { ...x, employeeId: best.emp.id } : x)) };
      } else out.push({ shift: sh, empId: null, warnings: 0, reason: 'No eligible candidate without a hard stop' });
    }
    return out;
  }, [s, cfg, shifts]);
  const [accept, setAccept] = useState<Record<string, boolean>>(() => Object.fromEntries(proposal.map((p) => [p.shift.id, !!p.empId])));
  const n = proposal.filter((p) => p.empId && accept[p.shift.id]).length;
  return (
    <Modal wide title="✦ AI schedule draft" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Discard</button><button className="btn primary" disabled={!n} onClick={() => {
      act('AI draft applied', (d) => {
        for (const p of proposal) {
          if (!p.empId || !accept[p.shift.id]) continue;
          const x = d.shifts.find((y) => y.id === p.shift.id)!;
          x.employeeId = p.empId; x.status = 'scheduled'; x.bids = [];
          notify(d, [p.empId], 'awarded', shiftVars(d, x), 'awarded', ['calendar']);
          const v = evaluate(d, cfg, x, p.empId);
          if (v.some((q) => q.ruleId === 'r-ot')) startApproval(d, cfg, 'overtime', x.id, `Overtime: ${empById(d, p.empId)!.name} ${x.date} ${x.start}`, me.id, deptId);
        }
      }, { category: 'Schedule', detail: `${n} assignments` });
      toast(`${n} shifts filled from AI draft`);
      onClose();
    }}>Apply {n} assignments</button></>}>
      <p className="muted">The draft ranks eligible staff by the department's CBA ordering ({deptById(s, deptId).orderingMode}), skips hard stops, avoids overtime where it can, and balances hours. You approve every assignment before it is applied.</p>
      <table className="tbl">
        <thead><tr><th /><th>Shift</th><th>Proposed</th><th>Why</th></tr></thead>
        <tbody>
          {proposal.map((p) => (
            <tr key={p.shift.id} className={p.empId ? '' : 'muted'}>
              <td><input type="checkbox" disabled={!p.empId} checked={!!accept[p.shift.id]} onChange={(e) => setAccept({ ...accept, [p.shift.id]: e.target.checked })} /></td>
              <td>{fmtShort(p.shift.date)} {p.shift.start}–{p.shift.end} · {posById(s, p.shift.positionId).name}</td>
              <td>{p.empId ? <><b>{empById(s, p.empId)?.name}</b> {p.warnings > 0 && <Badge tone="amber">{p.warnings} warn</Badge>}</> : <Badge tone="red">Unfilled</Badge>}</td>
              <td className="small">{p.reason}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  );
}

const PATTERNS: Record<string, { label: string; cycle: number[]; note: string }> = {
  fixed: { label: 'Fixed (Mon–Fri)', cycle: [1, 1, 1, 1, 1, 0, 0], note: 'Same days every week' },
  panama: { label: '2-2-3 rotating (Panama)', cycle: [1, 1, 0, 0, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0], note: '14-day cycle, every other weekend off' },
  fourOn: { label: '4 on / 4 off', cycle: [1, 1, 1, 1, 0, 0, 0, 0], note: '8-day rotating cycle' },
  t2448: { label: '24 on / 48 off', cycle: [1, 0, 0], note: 'Fire/EMS platoon tour' },
  kelly: { label: 'Kelly 9-day', cycle: [1, 0, 1, 0, 1, 0, 0, 0, 0], note: 'Kelly day built into cycle' },
  weekend: { label: 'Weekends only', cycle: [0, 0, 0, 0, 0, 1, 1], note: 'Sat & Sun' },
  split: { label: 'Split shift (Mon–Fri, 2 blocks)', cycle: [1, 1, 1, 1, 1, 0, 0], note: 'Adds a second block 16:00–20:00' },
};

function RotationGen({ deptId, ws, onClose }: { deptId: string; ws: string; onClose: () => void }) {
  const { s, cfg, act, toast } = useStore();
  const positions = s.positions.filter((p) => p.departmentId === deptId);
  const [pattern, setPattern] = useState('panama');
  const [posId, setPosId] = useState(positions[0].id);
  const [empId, setEmpId] = useState('');
  const [start, setStart] = useState(ws);
  const [weeks, setWeeks] = useState(2);
  const [tpl, setTpl] = useState(deptById(s, deptId).kind === 'Fire/EMS' ? 't24' : 'd12');
  const t = TEMPLATES.find((x) => x.id === tpl)!;
  const candidates = s.employees.filter((e) => e.assignments.some((a) => a.positionId === posId));
  const p = PATTERNS[pattern];
  const draft: Shift[] = [];
  for (let i = 0; i < weeks * 7; i++) {
    const date = addDays(start, i);
    if (!p.cycle[diffDays(start, date) % p.cycle.length]) continue;
    draft.push({ ...newShift(date, posId, pattern === 'split' ? '06:00' : t.start, pattern === 'split' ? '10:00' : t.end), employeeId: empId || null, status: empId ? 'scheduled' : 'open', openReason: empId ? undefined : 'Rotation slot' });
    if (pattern === 'split') draft.push({ ...newShift(date, posId, '16:00', '20:00'), employeeId: empId || null, status: empId ? 'scheduled' : 'open' });
  }
  let sim = s;
  let blocks = 0;
  let warns = 0;
  for (const d of draft) {
    if (d.employeeId) {
      const v = evaluate(sim, cfg, d, d.employeeId);
      if (hasBlock(v)) blocks++; else if (v.length) warns++;
    }
    sim = { ...sim, shifts: [...sim.shifts, d] };
  }
  return (
    <Modal title="Generate rotation pattern" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!draft.length} onClick={() => {
      act(`Rotation generated: ${p.label}`, (d) => { d.shifts.push(...draft); }, { category: 'Schedule', detail: `${draft.length} shifts` });
      toast(`${draft.length} shifts created`); onClose();
    }}>Create {draft.length} shifts</button></>}>
      <div className="form-grid">
        <Field label="Pattern" hint={p.note}><select value={pattern} onChange={(e) => setPattern(e.target.value)}>{Object.entries(PATTERNS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>
        <Field label="Shift template"><select value={tpl} onChange={(e) => setTpl(e.target.value)} disabled={pattern === 'split'}>{TEMPLATES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></Field>
        <Field label="Position"><select value={posId} onChange={(e) => { setPosId(e.target.value); setEmpId(''); }}>{positions.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
        <Field label="Assign to"><select value={empId} onChange={(e) => setEmpId(e.target.value)}><option value="">Leave as open slots</option>{candidates.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Start date"><input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
        <Field label="Weeks"><input type="number" min={1} max={8} value={weeks} onChange={(e) => setWeeks(Number(e.target.value))} /></Field>
      </div>
      <div className="pattern-preview">
        {Array.from({ length: Math.min(28, weeks * 7) }, (_, i) => addDays(start, i)).map((d) => (
          <span key={d} className={`pp ${p.cycle[diffDays(start, d) % p.cycle.length] ? 'on' : ''}`} title={d}>{fmtDow(d).slice(0, 2)}</span>
        ))}
      </div>
      <p className={blocks ? 'err-text' : 'muted'}>{draft.length} shifts · {blocks} with hard stops · {warns} with warnings{blocks ? '. Blocked shifts will show as conflicts.' : ''}</p>
    </Modal>
  );
}
