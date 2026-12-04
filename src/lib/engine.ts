import type {
  Config, Department, Employee, Position, Punch, Rule, Shift, State,
} from '../types';
import {
  addDays, atTime, dayOfWeek, diffDays, fmtDow, hoursBetween, isWeekend, rangeOverlap, round1, round2,
  shiftEnd, shiftHours, shiftStart, today, weekStartOf,
} from './dates';

export interface Violation {
  ruleId: string;
  rule: string;
  layer: string;
  severity: 'warn' | 'block';
  message: string;
  citation?: string;
}

// ───────── Lookups ─────────
export const posById = (s: State, id: string): Position =>
  s.positions.find((p) => p.id === id) ?? s.positions[0];
export const deptById = (s: State, id: string): Department =>
  s.departments.find((d) => d.id === id) ?? s.departments[0];
export const empById = (s: State, id: string | null | undefined): Employee | undefined =>
  id ? s.employees.find((e) => e.id === id) : undefined;
export const deptOfShift = (s: State, sh: Shift) => deptById(s, posById(s, sh.positionId).departmentId);
export const empName = (s: State, id: string | null | undefined) => empById(s, id)?.name ?? '—';
export const primaryAssignment = (e: Employee) => e.assignments.find((a) => a.primary) ?? e.assignments[0];
export const primaryDeptId = (s: State, e: Employee) => {
  const a = primaryAssignment(e);
  return a ? posById(s, a.positionId).departmentId : '';
};
export const empDeptIds = (s: State, e: Employee) =>
  Array.from(new Set(e.assignments.map((a) => posById(s, a.positionId).departmentId)));

export const rateFor = (e: Employee, positionId?: string) => {
  const a = e.assignments.find((x) => x.positionId === positionId) ?? primaryAssignment(e);
  return a?.payRate ?? 0;
};

export function activeConfig(s: State, onDate = today()): Config {
  if (s.environment === 'sandbox') return s.sandbox;
  const rels = [...s.releases].sort((a, b) => b.version - a.version);
  const rel = rels.find((r) => r.effectiveDate <= onDate) ?? rels[rels.length - 1];
  return rel.config;
}

export const currentRelease = (s: State, onDate = today()) => {
  const rels = [...s.releases].sort((a, b) => b.version - a.version);
  return rels.find((r) => r.effectiveDate <= onDate) ?? rels[rels.length - 1];
};

// ───────── Hours helpers ─────────
export const empShifts = (s: State, empId: string, excludeId?: string) =>
  s.shifts.filter((x) => x.employeeId === empId && x.id !== excludeId);

export function hoursInWeek(s: State, empId: string, ws: string, extra?: Shift, excludeId?: string) {
  const we = addDays(ws, 7);
  let h = 0;
  for (const sh of empShifts(s, empId, excludeId)) if (sh.date >= ws && sh.date < we) h += shiftHours(sh);
  if (extra && extra.date >= ws && extra.date < we) h += shiftHours(extra);
  return h;
}

export const onLeave = (s: State, empId: string, date: string) =>
  s.leaves.find((l) => l.employeeId === empId && l.status === 'approved' && date >= l.start && date <= l.end);

export function otThresholdWeekly(cfg: Config, deptId: string) {
  const f = cfg.pay.flsa7k;
  if (f.enabled && f.departmentIds.includes(deptId)) return round1((f.threshold * 7) / f.periodDays);
  return cfg.pay.weeklyOT;
}

// ───────── Labor rules engine ─────────
function ruleApplies(r: Rule, emp: Employee, dept: Department) {
  if (!r.enabled) return false;
  if (r.departmentId && r.departmentId !== dept.id) return false;
  if (r.workerType && r.workerType !== emp.type) return false;
  return true;
}

export function evaluate(s: State, cfg: Config, shift: Shift, empId: string): Violation[] {
  const emp = empById(s, empId);
  if (!emp) return [];
  const pos = posById(s, shift.positionId);
  const dept = deptById(s, pos.departmentId);
  const cand: Shift = { ...shift, employeeId: empId };
  const others = empShifts(s, empId, shift.id);
  const cs = shiftStart(cand);
  const ce = shiftEnd(cand);
  const hrs = shiftHours(cand);
  const weekH = hoursInWeek(s, empId, weekStartOf(cand.date), cand, shift.id);
  const out: Violation[] = [];
  const push = (r: Rule, message: string) =>
    out.push({ ruleId: r.id, rule: r.name, layer: r.layer, severity: r.severity, message, citation: r.citation });

  for (const r of cfg.rules) {
    if (!ruleApplies(r, emp, dept)) continue;
    switch (r.kind) {
      case 'qualification':
        if (!emp.assignments.some((a) => a.positionId === pos.id)) push(r, `No ${pos.name} job assignment`);
        break;
      case 'credential':
        for (const c of pos.requiredCreds) {
          const cr = emp.credentials.find((x) => x.name === c);
          if (!cr) push(r, `Missing ${c}`);
          else if (cr.expires < cand.date) push(r, `${c} expired ${cr.expires}`);
        }
        break;
      case 'doubleBooking': {
        const o = others.find((x) => shiftStart(x) < ce && shiftEnd(x) > cs);
        if (o) push(r, `Overlaps ${o.date} ${o.start}–${o.end}`);
        break;
      }
      case 'minRestHours': {
        let minGap = Infinity;
        for (const x of others) {
          const xs = shiftStart(x);
          const xe = shiftEnd(x);
          if (xs < ce && xe > cs) continue;
          const gap = xe <= cs ? hoursBetween(xe, cs) : hoursBetween(ce, xs);
          if (gap < minGap) minGap = gap;
        }
        if (minGap < (r.value ?? 0)) push(r, `Only ${round1(minGap)} h rest (needs ${r.value} h)`);
        break;
      }
      case 'maxShiftHours':
        if (hrs > (r.value ?? 24)) push(r, `${round1(hrs)} h shift exceeds ${r.value} h`);
        break;
      case 'maxWeeklyHours':
      case 'statusWeeklyCap':
        if (weekH > (r.value ?? 999)) push(r, `${round1(weekH)} h this week exceeds ${r.value} h`);
        break;
      case 'overtimeAlert': {
        const thr = otThresholdWeekly(cfg, dept.id);
        if (weekH > thr) push(r, `Creates ${round1(Math.min(hrs, weekH - thr))} h overtime (${round1(weekH)} h vs ${thr} h)`);
        break;
      }
      case 'leave': {
        const l = onLeave(s, empId, cand.date);
        if (l) push(r, `On approved ${l.type} leave`);
        break;
      }
      case 'fitnessForDuty': {
        const last = [...emp.fitness].sort((a, b) => b.date.localeCompare(a.date))[0];
        if (!last) push(r, 'No fitness-for-duty declaration on file');
        else if (!last.fit) push(r, `Declared unfit on ${last.date}`);
        else if (diffDays(last.date, cand.date) > (r.value ?? 30)) push(r, `Last declaration ${last.date} (> ${r.value} days)`);
        break;
      }
      case 'maxConsecutiveDays': {
        const days = new Set(others.map((x) => x.date));
        days.add(cand.date);
        let n = 1;
        let d = addDays(cand.date, -1);
        while (days.has(d)) { n++; d = addDays(d, -1); }
        d = addDays(cand.date, 1);
        while (days.has(d)) { n++; d = addDays(d, 1); }
        if (n > (r.value ?? 6)) push(r, `${n} consecutive days`);
        break;
      }
      case 'unavailability':
        if (emp.preferences.unavailableDays.includes(dayOfWeek(cand.date))) push(r, `Declared unavailable on ${fmtDow(cand.date)}`);
        break;
    }
  }
  return out;
}

export const hasBlock = (v: Violation[]) => v.some((x) => x.severity === 'block');
export const shiftViolations = (s: State, cfg: Config, sh: Shift) =>
  sh.employeeId ? evaluate(s, cfg, sh, sh.employeeId) : [];

// ───────── Eligible pool (open shifts / bidding) ─────────
export interface Candidate {
  emp: Employee;
  violations: Violation[];
  weekHours: number;
  reason: string;
  bid: boolean;
  rank: number;
}

export function eligiblePool(s: State, cfg: Config, shift: Shift): Candidate[] {
  const dept = deptOfShift(s, shift);
  const ws = weekStartOf(shift.date);
  const night = Number(shift.start.slice(0, 2)) >= 18;
  const list = s.employees
    .filter((e) => e.status === 'Active' && e.assignments.some((a) => a.positionId === shift.positionId) && e.id !== shift.employeeId)
    .map((emp) => {
      const violations = evaluate(s, cfg, shift, emp.id);
      const weekHours = hoursInWeek(s, emp.id, ws, undefined, shift.id);
      let reason = '';
      switch (dept.orderingMode) {
        case 'seniority': reason = `Seniority ${emp.seniorityDate}`; break;
        case 'qualification': reason = `${emp.credentials.length} credentials${primaryAssignment(emp)?.positionId === shift.positionId ? ' · primary' : ''}`; break;
        case 'preference': reason = night ? (emp.preferences.prefersNights ? 'Prefers nights' : 'Day preference') : (emp.preferences.prefersNights ? 'Prefers nights' : 'Prefers days'); break;
        case 'rotation': reason = emp.lastCalloutAt ? `Last call-out ${emp.lastCalloutAt.slice(0, 10)}` : 'Never called out'; break;
      }
      return { emp, violations, weekHours, reason, bid: shift.bids.some((b) => b.employeeId === emp.id), rank: 0 };
    });

  const modeKey = (c: Candidate): string | number => {
    switch (dept.orderingMode) {
      case 'seniority': return c.emp.seniorityDate;
      case 'qualification': return (primaryAssignment(c.emp)?.positionId === shift.positionId ? 0 : 1000) - c.emp.credentials.length;
      case 'preference': return night === c.emp.preferences.prefersNights ? 0 : 1;
      case 'rotation': return c.emp.lastCalloutAt ?? '0000';
    }
  };
  list.sort((a, b) => {
    const ba = hasBlock(a.violations) ? 1 : 0;
    const bb = hasBlock(b.violations) ? 1 : 0;
    if (ba !== bb) return ba - bb;
    const ka = modeKey(a);
    const kb = modeKey(b);
    if (ka !== kb) return ka < kb ? -1 : 1;
    return a.weekHours - b.weekHours; // OT equalization tie-break
  });
  list.forEach((c, i) => (c.rank = i + 1));
  return list;
}

// ───────── Pay & overtime ─────────
export interface PayLine {
  code: string;
  label: string;
  hours: number;
  rate: number;
  amount: number;
  departmentId: string;
  gl: string;
  grantId?: string;
}

export interface PayResult {
  hours: number;
  reg: number;
  ot: number;
  dt: number;
  leave: number;
  premiumHours: number;
  gross: number;
  lines: PayLine[];
}

interface Segment { start: Date; end: Date; rate: number; deptId: string; grantId?: string; premiums: string[]; date: string; }

const roundTo = (d: Date, min: number) => {
  if (!min) return d;
  const ms = min * 60000;
  return new Date(Math.round(d.getTime() / ms) * ms);
};

function segmentsFor(s: State, cfg: Config, emp: Employee, ws: string, source: 'actual' | 'scheduled'): Segment[] {
  const we = addDays(ws, 7);
  const segs: Segment[] = [];
  if (source === 'scheduled') {
    for (const sh of s.shifts) {
      if (sh.employeeId !== emp.id || sh.date < ws || sh.date >= we) continue;
      segs.push({
        start: shiftStart(sh), end: shiftEnd(sh), rate: rateFor(emp, sh.positionId),
        deptId: posById(s, sh.positionId).departmentId, grantId: sh.grantId, premiums: sh.premiums, date: sh.date,
      });
    }
  } else {
    for (const p of s.punches) {
      if (p.employeeId !== emp.id || !p.out) continue;
      const date = toLocalDate(p.in);
      if (date < ws || date >= we) continue;
      const sh = p.shiftId ? s.shifts.find((x) => x.id === p.shiftId) : undefined;
      const posId = sh?.positionId ?? primaryAssignment(emp)?.positionId;
      segs.push({
        start: roundTo(new Date(p.in), cfg.pay.roundingMinutes), end: roundTo(new Date(p.out), cfg.pay.roundingMinutes),
        rate: rateFor(emp, posId), deptId: posId ? posById(s, posId).departmentId : '',
        grantId: sh?.grantId, premiums: sh?.premiums ?? [], date,
      });
    }
  }
  return segs.sort((a, b) => a.start.getTime() - b.start.getTime());
}

export function computePay(s: State, cfg: Config, empId: string, ws: string, source: 'actual' | 'scheduled'): PayResult {
  const emp = empById(s, empId);
  const res: PayResult = { hours: 0, reg: 0, ot: 0, dt: 0, leave: 0, premiumHours: 0, gross: 0, lines: [] };
  if (!emp) return res;
  const pay = cfg.pay;
  const weeklyThr = otThresholdWeekly(cfg, primaryDeptId(s, emp));
  const dayTotals: Record<string, number> = {};
  let weekReg = 0;

  const add = (code: string, label: string, hours: number, rate: number, deptId: string, grantId?: string, amountOverride?: number) => {
    if (hours <= 0.001) return;
    const dept = s.departments.find((d) => d.id === deptId);
    const grant = grantId ? s.grants.find((g) => g.id === grantId) : undefined;
    const gl = grant?.glAccount ?? dept?.glAccount ?? '0000';
    const amount = amountOverride ?? hours * rate;
    const ex = res.lines.find((l) => l.code === code && l.departmentId === deptId && l.grantId === grantId && l.rate === rate);
    if (ex) { ex.hours += hours; ex.amount += amount; }
    else res.lines.push({ code, label, hours, rate, amount, departmentId: deptId, gl, grantId });
  };

  for (const seg of segmentsFor(s, cfg, emp, ws, source)) {
    const h = hoursBetween(seg.start, seg.end);
    if (h <= 0) continue;
    const before = dayTotals[seg.date] ?? 0;
    dayTotals[seg.date] = before + h;
    let regH = h;
    let otH = 0;
    let dtH = 0;
    const over = (thr: number) => Math.max(0, before + h - Math.max(before, thr));
    const is7k = pay.flsa7k.enabled && pay.flsa7k.departmentIds.includes(seg.deptId); // 7(k): work-period OT only
    if (pay.dailyOT != null && !is7k) {
      dtH = pay.dailyDT != null ? over(pay.dailyDT) : 0;
      otH = over(pay.dailyOT) - dtH;
      regH = h - otH - dtH;
    }
    const room = Math.max(0, weeklyThr - weekReg);
    if (regH > room) { otH += regH - room; regH = room; }
    weekReg += regH;

    add('REG', 'Regular', regH, seg.rate, seg.deptId, seg.grantId);
    add('OT15', `Overtime ${pay.otMultiplier}x`, otH, round2(seg.rate * pay.otMultiplier), seg.deptId, seg.grantId);
    add('DT20', `Double time ${pay.dtMultiplier}x`, dtH, round2(seg.rate * pay.dtMultiplier), seg.deptId, seg.grantId);
    res.reg += regH; res.ot += otH; res.dt += dtH; res.hours += h;

    // Holiday premium
    const hol = pay.holidays.find((x) => x.date === seg.date);
    if (hol) add('HOL', `Holiday premium (${hol.name})`, h, round2(seg.rate * (pay.holidayMultiplier - 1)), seg.deptId, seg.grantId);

    // Night differential
    let nightH = 0;
    for (const d of [addDays(seg.date, -1), seg.date]) {
      const ns = atTime(d, pay.nightDiff.start);
      let ne = atTime(d, pay.nightDiff.end);
      if (ne <= ns) ne = atTime(addDays(d, 1), pay.nightDiff.end);
      nightH += rangeOverlap(seg.start, seg.end, ns, ne);
    }
    add('NDIFF', 'Night differential', nightH, pay.nightDiff.perHour, seg.deptId, seg.grantId);
    res.premiumHours += nightH;

    // Weekend differential
    let wkH = 0;
    for (const d of [seg.date, addDays(seg.date, 1)]) {
      if (isWeekend(d)) wkH += rangeOverlap(seg.start, seg.end, atTime(d, '00:00'), atTime(addDays(d, 1), '00:00'));
    }
    add('WKND', 'Weekend differential', wkH, pay.weekendDiff, seg.deptId, seg.grantId);

    // Shift premiums (charge, preceptor, call-back…)
    for (const code of seg.premiums) {
      const p = pay.premiums.find((x) => x.code === code);
      if (p) add(p.code, p.name, h, p.perHour, seg.deptId, seg.grantId);
    }
  }

  // Leave / PTO
  const we = addDays(ws, 7);
  const codes: Record<string, string> = { Vacation: 'VAC', Sick: 'SICK', Comp: 'COMP', Parental: 'PAR', FMLA: 'FMLA' };
  for (const l of s.leaves) {
    if (l.employeeId !== empId || l.status !== 'approved') continue;
    for (let d = l.start; d <= l.end; d = addDays(d, 1)) {
      if (d < ws || d >= we) continue;
      const rate = l.type === 'FMLA' ? 0 : rateFor(emp);
      add(codes[l.type], `${l.type} leave`, l.hoursPerDay, rate, primaryDeptId(s, emp));
      res.leave += l.hoursPerDay;
    }
  }

  res.lines.forEach((l) => { l.hours = round2(l.hours); l.amount = round2(l.amount); });
  res.gross = round2(res.lines.reduce((a, l) => a + l.amount, 0));
  res.hours = round2(res.hours); res.reg = round2(res.reg); res.ot = round2(res.ot); res.dt = round2(res.dt);
  return res;
}

/** Labor cost by department for a week (scheduled), including open-shift exposure */
export function laborCostWeek(s: State, cfg: Config, ws: string) {
  const byDept: Record<string, { cost: number; reg: number; ot: number; dt: number; prem: number; openCost: number; hours: number }> = {};
  const byGrant: Record<string, number> = {};
  for (const d of s.departments) byDept[d.id] = { cost: 0, reg: 0, ot: 0, dt: 0, prem: 0, openCost: 0, hours: 0 };
  for (const e of s.employees) {
    const r = computePay(s, cfg, e.id, ws, 'scheduled');
    for (const l of r.lines) {
      const b = byDept[l.departmentId];
      if (!b) continue;
      b.cost += l.amount;
      if (l.code === 'REG') { b.reg += l.amount; b.hours += l.hours; }
      else if (l.code === 'OT15') { b.ot += l.amount; b.hours += l.hours; }
      else if (l.code === 'DT20') { b.dt += l.amount; b.hours += l.hours; }
      else if (!['VAC', 'SICK', 'COMP', 'PAR', 'FMLA'].includes(l.code)) b.prem += l.amount;
      if (l.grantId) byGrant[l.grantId] = (byGrant[l.grantId] ?? 0) + l.amount;
    }
  }
  const we = addDays(ws, 7);
  for (const sh of s.shifts) {
    if (sh.employeeId || sh.date < ws || sh.date >= we) continue;
    const pos = posById(s, sh.positionId);
    const rates = s.employees.flatMap((e) => e.assignments.filter((a) => a.positionId === pos.id).map((a) => a.payRate));
    const avg = rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : 30;
    byDept[pos.departmentId].openCost += shiftHours(sh) * avg;
  }
  return { byDept, byGrant };
}

// ───────── Coverage ─────────
export function coverage(s: State, deptId: string, date: string) {
  const dept = deptById(s, deptId);
  const shifts = s.shifts.filter((sh) => posById(s, sh.positionId).departmentId === deptId);
  const noon = atTime(date, '12:00');
  const night = atTime(date, '23:00');
  const covers = (sh: Shift, t: Date) => shiftStart(sh) <= t && shiftEnd(sh) > t;
  const day = shifts.filter((sh) => sh.employeeId && covers(sh, noon)).length;
  const nightC = shifts.filter((sh) => sh.employeeId && covers(sh, night)).length;
  const openDay = shifts.filter((sh) => !sh.employeeId && covers(sh, noon)).length;
  const openNight = shifts.filter((sh) => !sh.employeeId && covers(sh, night)).length;
  const ok = day >= dept.minStaff.day && nightC >= dept.minStaff.night;
  return { day, night: nightC, openDay, openNight, minDay: dept.minStaff.day, minNight: dept.minStaff.night, ok };
}

// ───────── Timesheet exceptions ─────────
export interface TsException { date: string; type: string; detail: string; severity: 'warn' | 'block'; shiftId?: string; punchId?: string; }

export function timesheetExceptions(s: State, cfg: Config, empId: string, ws: string): TsException[] {
  const we = addDays(ws, 7);
  const now = new Date();
  const out: TsException[] = [];
  const grace = cfg.pay.graceMinutes;
  for (const sh of s.shifts) {
    if (sh.employeeId !== empId || sh.date < ws || sh.date >= we) continue;
    const st = shiftStart(sh);
    const en = shiftEnd(sh);
    if (st > now) continue;
    if (onLeave(s, empId, sh.date)) continue;
    const p = s.punches.find((x) => x.shiftId === sh.id);
    if (!p) {
      if (now.getTime() - st.getTime() > grace * 60000) out.push({ date: sh.date, type: 'No-show', detail: `No punch for ${sh.start}–${sh.end}`, severity: 'block', shiftId: sh.id });
      continue;
    }
    const late = (new Date(p.in).getTime() - st.getTime()) / 60000;
    if (late > grace) out.push({ date: sh.date, type: 'Late in', detail: `${Math.round(late)} min late`, severity: 'warn', shiftId: sh.id, punchId: p.id });
    if (!p.out && now.getTime() - en.getTime() > 2 * 3600000) out.push({ date: sh.date, type: 'Missing out-punch', detail: 'No clock-out recorded', severity: 'block', shiftId: sh.id, punchId: p.id });
    if (p.out) {
      const early = (en.getTime() - new Date(p.out).getTime()) / 60000;
      if (early > grace) out.push({ date: sh.date, type: 'Early out', detail: `${Math.round(early)} min early`, severity: 'warn', shiftId: sh.id, punchId: p.id });
    }
  }
  for (const p of s.punches) {
    if (p.employeeId !== empId) continue;
    const d = toLocalDate(p.in);
    if (d < ws || d >= we) continue;
    if (!p.shiftId) out.push({ date: d, type: 'Unscheduled', detail: 'Punch without a scheduled shift', severity: 'warn', punchId: p.id });
    for (const f of p.flags) out.push({ date: d, type: 'Punch flag', detail: f, severity: 'warn', punchId: p.id });
  }
  const pay = computePay(s, cfg, empId, ws, 'actual');
  if (pay.ot + pay.dt > 0) {
    const anyApproved = s.shifts.some((x) => x.employeeId === empId && x.date >= ws && x.date < we && x.otApproved);
    if (!anyApproved) out.push({ date: ws, type: 'Unapproved OT', detail: `${round1(pay.ot + pay.dt)} h overtime without approval`, severity: 'warn' });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export const toLocalDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const punchHours = (p: Punch) => (p.out ? hoursBetween(new Date(p.in), new Date(p.out)) : 0);

// ───────── Credentials ─────────
export function expiringCredentials(s: State, withinDays = 60) {
  const t = today();
  const out: { emp: Employee; name: string; expires: string; days: number }[] = [];
  for (const e of s.employees) {
    if (e.status === 'Terminated') continue;
    for (const c of e.credentials) {
      const days = diffDays(t, c.expires);
      if (days <= withinDays) out.push({ emp: e, name: c.name, expires: c.expires, days });
    }
  }
  return out.sort((a, b) => a.days - b.days);
}

// ───────── Forecasting ─────────
export function hash01(str: string) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967295;
}

export interface ForecastRow {
  date: string;
  demand: number;
  recommended: number;
  scheduled: number;
  filled: number;
  gap: number;
  reasons: string[];
}

export function forecast(s: State, dept: Department, date: string, multiplier = 1): ForecastRow {
  const dow = dayOfWeek(date);
  let wf = 1;
  let wfReason = '';
  if (dept.kind === 'Parks') { if (dow >= 5) { wf = 1.35; wfReason = 'Weekend attendance pattern (+35%)'; } }
  else if (dept.kind === 'Fire/EMS') { if (dow >= 4) { wf = 1.12; wfReason = 'Fri–Sun call volume pattern (+12%)'; } }
  else if (dept.kind === 'Hospital') { if (dow === 0) { wf = 1.08; wfReason = 'Monday admissions surge (+8%)'; } else if (dow >= 5) { wf = 0.94; wfReason = 'Weekend discharge dip (−6%)'; } }
  const noise = 0.92 + hash01(dept.id + date) * 0.16;
  const evs = dept.events.filter((e) => e.date === date);
  const ev = evs.reduce((a, e) => a * (1 + e.uplift), 1);
  const demand = Math.round(dept.demandBase * wf * noise * ev * multiplier);
  const minTotal = dept.minStaff.day + dept.minStaff.night;
  const byRatio = Math.ceil(demand / dept.unitsPerStaff);
  const recommended = Math.max(minTotal, byRatio);
  const shifts = s.shifts.filter((sh) => sh.date === date && posById(s, sh.positionId).departmentId === dept.id);
  const scheduled = shifts.length;
  const filled = shifts.filter((x) => x.employeeId).length;
  const pct = Math.round((demand / dept.demandBase - 1) * 100);
  const reasons = [
    `${dept.demandDriver} forecast ${demand} (${pct >= 0 ? '+' : ''}${pct}% vs baseline ${dept.demandBase})`,
    `Staffing ratio 1 : ${dept.unitsPerStaff} → ${byRatio} shifts`,
    `Minimum staffing floor ${minTotal} shifts`,
  ];
  if (wfReason) reasons.splice(1, 0, wfReason);
  evs.forEach((e) => reasons.splice(1, 0, `Event: ${e.label} (+${Math.round(e.uplift * 100)}%)`));
  if (multiplier !== 1) reasons.push(`What-if adjustment ×${multiplier.toFixed(2)}`);
  return { date, demand, recommended, scheduled, filled, gap: recommended - scheduled, reasons };
}
