// Mutation helpers that operate on a draft State (called inside store.act)
import type {
  Approval, Channel, Config, Employee, RoleKey, Shift, State, WorkflowTrigger,
} from '../types';
import { tr } from '../i18n';
import { addDays, fmtShort, nowISO, uid } from './dates';
import { deptById, deptOfShift, empById, posById, primaryDeptId, rateFor } from './engine';

export function audit(d: State, actorId: string, action: string, category: string, detail?: string) {
  d.audit.unshift({ id: uid('au'), at: nowISO(), actorId, action, detail, category });
  if (d.audit.length > 600) d.audit.length = 600;
}

export function notify(
  d: State, toIds: string[], key: string, vars: Record<string, string | number>, kind: string, extra: Channel[] = [],
) {
  for (const id of Array.from(new Set(toIds))) {
    const e = empById(d, id);
    if (!e) continue;
    const channels: Channel[] = ['in-app'];
    if (e.notify.push) channels.push('push');
    if (e.notify.email) channels.push('email');
    if (e.notify.sms && (kind === 'openShift' || kind === 'emergency' || kind === 'awarded')) channels.push('sms');
    for (const c of extra) if (!channels.includes(c)) channels.push(c);
    d.notifications.unshift({
      id: uid('n'), at: nowISO(), to: id, channels,
      subject: tr(e.language, `n.${key}.subject`, vars),
      body: tr(e.language, `n.${key}.body`, vars),
      lang: e.language, kind, read: false,
    });
  }
  if (d.notifications.length > 800) d.notifications.length = 800;
}

export const shiftVars = (d: State, sh: Shift) => ({
  pos: posById(d, sh.positionId).name, date: fmtShort(sh.date), start: sh.start, end: sh.end, dept: deptOfShift(d, sh).name,
});

/** Employees holding a role who cover a department (scope empty = all) */
export function approversFor(d: State, role: RoleKey, deptId?: string) {
  return d.employees.filter(
    (e) => e.status !== 'Terminated' && e.role === role && (!deptId || e.scopeDeptIds.length === 0 || e.scopeDeptIds.includes(deptId)),
  );
}

export function canActOnStep(me: Employee, role: RoleKey, deptId?: string) {
  if (me.role === 'sysAdmin') return true;
  if (me.role !== role) return false;
  return !deptId || me.scopeDeptIds.length === 0 || me.scopeDeptIds.includes(deptId);
}

/** Starts the configured workflow. Returns null when no enabled workflow exists (auto-approved). */
export function startApproval(
  d: State, cfg: Config, trigger: WorkflowTrigger, refId: string, summary: string, requestedBy: string, deptId?: string,
): Approval | null {
  const wf = cfg.workflows.find((w) => w.trigger === trigger && w.enabled);
  if (!wf || wf.steps.length === 0) return null;
  const ap: Approval = {
    id: uid('ap'), kind: trigger, refId, summary, requestedBy, departmentId: deptId, createdAt: nowISO(), status: 'pending',
    steps: wf.steps.map((st, i) => ({ role: st.role, label: st.label, status: i === 0 ? 'pending' : 'waiting' })),
  };
  d.approvals.unshift(ap);
  const first = ap.steps[0];
  notify(d, approversFor(d, first.role, deptId).map((e) => e.id), 'approval', { summary, step: first.label }, 'approval');
  return ap;
}

export function decideApproval(d: State, cfg: Config, approvalId: string, actor: Employee, decision: 'approved' | 'denied', comment = '') {
  const ap = d.approvals.find((a) => a.id === approvalId);
  if (!ap || ap.status !== 'pending') return;
  const idx = ap.steps.findIndex((s) => s.status === 'pending');
  if (idx < 0) return;
  const step = ap.steps[idx];
  step.status = decision;
  step.by = actor.id;
  step.at = nowISO();
  step.comment = comment;
  audit(d, actor.id, `${decision === 'approved' ? 'Approved' : 'Denied'} step "${step.label}"`, 'Approvals', ap.summary);
  if (decision === 'denied') {
    ap.status = 'denied';
    applyApprovalEffect(d, cfg, ap, actor);
    return;
  }
  const next = ap.steps[idx + 1];
  if (next) {
    next.status = 'pending';
    notify(d, approversFor(d, next.role, ap.departmentId).map((e) => e.id), 'approval', { summary: ap.summary, step: next.label }, 'approval');
  } else {
    ap.status = 'approved';
    applyApprovalEffect(d, cfg, ap, actor);
  }
}

export function applyApprovalEffect(d: State, cfg: Config, ap: Approval, actor: Employee) {
  const ok = ap.status === 'approved';
  switch (ap.kind) {
    case 'leave': {
      const l = d.leaves.find((x) => x.id === ap.refId);
      if (l) finalizeLeave(d, l.id, ok ? 'approved' : 'denied', actor);
      break;
    }
    case 'swap': {
      const sw = d.swaps.find((x) => x.id === ap.refId);
      if (!sw) break;
      sw.status = ok ? 'approved' : 'denied';
      const sh = d.shifts.find((x) => x.id === sw.shiftId);
      if (ok && sh) {
        sh.employeeId = sw.toId;
        audit(d, actor.id, 'Swap applied', 'Schedule', `${sh.date} ${sh.start}`);
      }
      if (sh) notify(d, [sw.fromId, sw.toId], 'swap', { ...shiftVars(d, sh), status: sw.status }, 'swap');
      break;
    }
    case 'overtime': {
      const sh = d.shifts.find((x) => x.id === ap.refId);
      if (sh) {
        sh.otApproved = ok;
        if (!ok && sh.employeeId) {
          const was = sh.employeeId;
          sh.employeeId = null;
          sh.status = 'open';
          sh.openReason = 'Overtime not approved';
          notify(d, [was], 'removed', shiftVars(d, sh), 'schedule');
        }
      }
      break;
    }
    case 'override':
    case 'forecast':
      break;
  }
  void cfg;
}

export function finalizeLeave(d: State, leaveId: string, status: 'approved' | 'denied', actor: Employee) {
  const l = d.leaves.find((x) => x.id === leaveId);
  if (!l) return;
  l.status = status;
  const emp = empById(d, l.employeeId);
  if (!emp) return;
  if (status === 'approved') {
    let days = 0;
    for (let x = l.start; x <= l.end; x = addDays(x, 1)) days++;
    const hours = l.intermittent ? l.hoursPerDay : days * l.hoursPerDay;
    if (l.type !== 'FMLA') emp.balances[l.type] = Math.max(0, emp.balances[l.type] - hours);
    // Release affected shifts to the open-shift pool (vacancy detection)
    if (!l.intermittent) {
      for (const sh of d.shifts) {
        if (sh.employeeId === emp.id && sh.date >= l.start && sh.date <= l.end) {
          sh.employeeId = null;
          sh.status = 'open';
          sh.openReason = `Leave – ${l.type} (${emp.name})`;
          sh.bids = [];
        }
      }
    }
  }
  audit(d, actor.id, `Leave ${status}`, 'Leave', `${emp.name} ${l.type} ${l.start}→${l.end}`);
  notify(d, [emp.id], 'leave', { type: l.type, start: l.start, end: l.end, status }, 'leave');
}

export function awardShift(d: State, shiftId: string, empId: string, actorId: string, how: string) {
  const sh = d.shifts.find((x) => x.id === shiftId);
  const emp = empById(d, empId);
  if (!sh || !emp) return;
  sh.employeeId = empId;
  sh.status = 'scheduled';
  sh.bids = [];
  emp.lastCalloutAt = nowISO();
  audit(d, actorId, `Shift awarded (${how})`, 'Open shifts', `${emp.name} · ${sh.date} ${sh.start}–${sh.end} · ${posById(d, sh.positionId).name}`);
  notify(d, [empId], 'awarded', shiftVars(d, sh), 'awarded', ['calendar']);
}

export function offerShift(d: State, shiftId: string, toIds: string[], actorId: string) {
  const sh = d.shifts.find((x) => x.id === shiftId);
  if (!sh) return;
  sh.status = 'offered';
  sh.offeredAt = nowISO();
  sh.offeredTo = toIds;
  notify(d, toIds, 'openShift', shiftVars(d, sh), 'openShift');
  audit(d, actorId, `Open shift offered to ${toIds.length} on call-out list`, 'Open shifts', `${sh.date} ${sh.start} ${posById(d, sh.positionId).name}`);
  fireWebhook(d, 'shift.offered', `${sh.id}`);
}

export function fireWebhook(d: State, event: string, ref: string) {
  for (const w of d.webhooks) {
    if (!w.active || !w.events.includes(event)) continue;
    const integ = d.integrations.find((i) => i.method === 'Webhook');
    integ?.log.unshift({ at: nowISO(), ok: true, msg: `POST ${w.url} · ${event} · ${ref} → 200` });
  }
}

export function runAccruals(d: State, actorId: string) {
  for (const e of d.employees) {
    if (e.status !== 'Active') continue;
    for (const k of Object.keys(e.accrual) as (keyof typeof e.accrual)[]) e.balances[k] = Math.round((e.balances[k] + e.accrual[k]) * 100) / 100;
  }
  d.lastAccrualRun = nowISO();
  audit(d, actorId, 'Pay-period accruals posted', 'Leave', `${d.employees.length} employees`);
}

export const deptName = (d: State, id: string) => deptById(d, id).name;
export { rateFor, primaryDeptId };
