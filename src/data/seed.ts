import type {
  Config, Department, Employee, LeaveType, Position, Punch, PunchMethod, Rule, Shift, State, WorkerType,
} from '../types';
import {
  addDays, atTime, dayOfWeek, hoursBetween, nowISO, shiftEnd, shiftHours, shiftStart, today, weekDays, weekStartOf,
} from '../lib/dates';
import { evaluate, hash01 } from '../lib/engine';

const T = today();
const W0 = weekStartOf(T);
const YEAR = Number(T.slice(0, 4));
const ago = (days: number) => addDays(T, -days);
const yearsAgo = (y: number, m = 0) => addDays(T, -Math.round(y * 365 + m * 30));

// ───────── Organisation ─────────
const departments: Department[] = [
  {
    id: 'd-ms', entityId: 'e-health', division: 'Nursing Services', name: '4 West Med-Surg', kind: 'Hospital',
    costCenter: 'CC-4100', glAccount: '5100-4W', minStaff: { day: 3, night: 2 }, demandDriver: 'Patient census',
    demandBase: 26, unitsPerStaff: 5.2, budgetWeekly: 30000, orderingMode: 'seniority',
    geofence: { label: 'Riverbend Medical Center', lat: 41.8781, lng: -87.6298, radiusM: 150 }, ipAllow: '10.20.0.0/16',
    events: [{ date: addDays(T, 3), label: 'Elective ortho surgery block', uplift: 0.15 }],
  },
  {
    id: 'd-fp', entityId: 'e-health', division: 'Nursing Services', name: 'Nursing Float Pool', kind: 'Hospital',
    costCenter: 'CC-4190', glAccount: '5100-FP', minStaff: { day: 1, night: 0 }, demandDriver: 'House-wide census',
    demandBase: 6, unitsPerStaff: 6, budgetWeekly: 5200, orderingMode: 'qualification',
    geofence: { label: 'Riverbend Medical Center', lat: 41.8781, lng: -87.6298, radiusM: 150 }, ipAllow: '10.20.0.0/16',
    events: [],
  },
  {
    id: 'd-ems', entityId: 'e-city', division: 'Fire & Rescue', name: 'Fire Station 12 – EMS', kind: 'Fire/EMS',
    costCenter: 'CC-2212', glAccount: '6200-EMS', minStaff: { day: 2, night: 2 }, demandDriver: '911 call volume',
    demandBase: 18, unitsPerStaff: 9, budgetWeekly: 14500, orderingMode: 'rotation',
    geofence: { label: 'Station 12, 400 Oak St', lat: 41.89, lng: -87.64, radiusM: 120 }, ipAllow: '172.16.12.0/24',
    events: [{ date: addDays(T, 5), label: 'Riverfest street festival', uplift: 0.3 }],
  },
  {
    id: 'd-aq', entityId: 'e-city', division: 'Parks & Recreation', name: 'Riverside Aquatic Center', kind: 'Parks',
    costCenter: 'CC-3310', glAccount: '7300-AQ', minStaff: { day: 3, night: 0 }, demandDriver: 'Pool attendance',
    demandBase: 330, unitsPerStaff: 110, budgetWeekly: 3600, orderingMode: 'preference',
    geofence: { label: 'Riverside Aquatic Center', lat: 41.86, lng: -87.61, radiusM: 200 }, ipAllow: '172.16.33.0/24',
    events: [{ date: addDays(T, 6), label: 'Youth swim meet', uplift: 0.4 }],
  },
];

const positions: Position[] = [
  { id: 'p-rn', departmentId: 'd-ms', name: 'RN', requiredCreds: ['RN License', 'BLS'], union: 'RNA Local 1199 CBA' },
  { id: 'p-cna', departmentId: 'd-ms', name: 'CNA', requiredCreds: ['CNA Certification', 'BLS'], union: 'RNA Local 1199 CBA' },
  { id: 'p-frn', departmentId: 'd-fp', name: 'Float RN', requiredCreds: ['RN License', 'BLS', 'ACLS'], union: 'RNA Local 1199 CBA' },
  { id: 'p-pm', departmentId: 'd-ems', name: 'Paramedic', requiredCreds: ['Paramedic License', 'ACLS'], union: 'IAFF Local 2231 MOU' },
  { id: 'p-emt', departmentId: 'd-ems', name: 'EMT', requiredCreds: ['EMT-B'], union: 'IAFF Local 2231 MOU' },
  { id: 'p-lg', departmentId: 'd-aq', name: 'Lifeguard', requiredCreds: ['Lifeguard Cert', 'CPR/AED'] },
  { id: 'p-pa', departmentId: 'd-aq', name: 'Pool Attendant', requiredCreds: [] },
];

const zeroLeave = (): Record<LeaveType, number> => ({ Vacation: 0, Sick: 0, Comp: 0, Parental: 0, FMLA: 0 });

let badgeNo = 4100;
function E(
  id: string, name: string, type: WorkerType, entityId: string, senYears: number,
  assigns: [string, number, boolean?][], creds: [string, number][], extra: Partial<Employee> = {},
): Employee {
  badgeNo += 7;
  const first = name.split(' ')[0].toLowerCase();
  const last = name.split(' ').slice(-1)[0].toLowerCase();
  const ft = type === 'Full-time' || type === 'Union';
  return {
    id, name, type, entityId, badge: `B${badgeNo}`, pin: String(1000 + (badgeNo % 9000)).slice(-4),
    email: `${first}.${last}@riverbend.example`, phone: `(555) 01${String(badgeNo).slice(-2)}-${String(1000 + badgeNo).slice(-4)}`,
    status: 'Active', hireDate: yearsAgo(senYears, 1), seniorityDate: yearsAgo(senYears),
    assignments: assigns.map(([positionId, payRate, primary], i) => ({ id: `${id}-a${i}`, positionId, payRate, primary: primary ?? i === 0 })),
    credentials: creds.map(([n, days]) => ({ name: n, number: `${n.slice(0, 3).toUpperCase()}-${Math.floor(hash01(id + n) * 900000 + 100000)}`, expires: addDays(T, days) })),
    balances: { ...zeroLeave(), Vacation: ft ? 64 + Math.round(hash01(id) * 80) : 16, Sick: ft ? 40 + Math.round(hash01(id + 's') * 40) : 12, Comp: Math.round(hash01(id + 'c') * 16), Parental: ft ? 80 : 0, FMLA: ft ? 480 : 0 },
    accrual: { ...zeroLeave(), Vacation: ft ? 6.15 : 2, Sick: ft ? 3.7 : 1.5 },
    preferences: { prefersNights: false, unavailableDays: [] },
    language: 'en', notify: { push: true, sms: true, email: true }, custom: {}, checklist: [],
    fitness: [], role: 'employee', scopeDeptIds: [],
    ...extra,
  };
}

const RN = (d: number) => [['RN License', 400 + d], ['BLS', 300 + d]] as [string, number][];

const employees: Employee[] = [
  // Staff personas
  E('u-admin', 'Dana Whitaker', 'Full-time', 'e-health', 9, [], [], { role: 'sysAdmin', title: 'HR Systems Administrator' }),
  E('u-nm', 'Robert Hayes', 'Full-time', 'e-health', 14, [], [], { role: 'supervisor', scopeDeptIds: ['d-ms', 'd-fp'], title: 'Nurse Manager, 4 West' }),
  E('u-bc', 'Mike Torres', 'Union', 'e-city', 21, [], [], { role: 'supervisor', scopeDeptIds: ['d-ems'], title: 'Battalion Chief' }),
  E('u-aq', 'Kara Jensen', 'Full-time', 'e-city', 7, [], [], { role: 'deptAdmin', scopeDeptIds: ['d-aq'], title: 'Aquatics Supervisor' }),
  E('u-pay', 'Lisa Nguyen', 'Full-time', 'e-health', 6, [], [], { role: 'payroll', title: 'Payroll Specialist' }),
  // 4 West Med-Surg
  E('e-maria', 'Maria Santos', 'Union', 'e-health', 14, [['p-rn', 52.4]], RN(60), { supervisorId: 'u-nm', custom: { cf1: 'M', cf2: 'true' } }),
  E('e-james', 'James Okafor', 'Full-time', 'e-health', 11, [['p-rn', 49.8], ['p-frn', 51.0, false]], [...RN(120), ['ACLS', 200]], { supervisorId: 'u-nm' }),
  E('e-priya', 'Priya Raman', 'Full-time', 'e-health', 8, [['p-rn', 47.1]], [['RN License', 500], ['BLS', 12]], { supervisorId: 'u-nm' }),
  E('e-kevin', 'Kevin Liu', 'Part-time', 'e-health', 5, [['p-rn', 45.6]], [['RN License', 300], ['BLS', -5]], { supervisorId: 'u-nm' }),
  E('e-aisha', 'Aisha Bello', 'Full-time', 'e-health', 10, [['p-rn', 50.2]], RN(200), { supervisorId: 'u-nm', preferences: { prefersNights: true, unavailableDays: [] } }),
  E('e-tom', 'Tom Becker', 'Agency', 'e-health', 0.3, [['p-rn', 78.0]], RN(90), { supervisorId: 'u-nm', custom: { cf1: 'L' } }),
  E('e-rosa', 'Rosa Delgado', 'Full-time', 'e-health', 12, [['p-cna', 24.5], ['p-pa', 18.25, false]], [['CNA Certification', 250], ['BLS', 180]], { supervisorId: 'u-nm', language: 'es' }),
  E('e-marcus', 'Marcus Hill', 'Part-time', 'e-health', 3, [['p-cna', 21.9]], [['CNA Certification', 40], ['BLS', 200]], { supervisorId: 'u-nm' }),
  E('e-linh', 'Linh Tran', 'Full-time', 'e-health', 6, [['p-cna', 23.1]], [['CNA Certification', 330], ['BLS', 95]], { supervisorId: 'u-nm', preferences: { prefersNights: true, unavailableDays: [] } }),
  E('e-carmen', 'Carmen Ortiz', 'Full-time', 'e-health', 4, [['p-cna', 22.4]], [['CNA Certification', 410], ['BLS', 150]], { supervisorId: 'u-nm', language: 'es' }),
  E('e-elena', 'Elena Petrova', 'Full-time', 'e-health', 9, [['p-rn', 50.9]], RN(140), { supervisorId: 'u-nm' }),
  E('e-sarah', 'Sarah Mitchell', 'Part-time', 'e-health', 3, [['p-rn', 46.3]], RN(250), { supervisorId: 'u-nm', preferences: { prefersNights: true, unavailableDays: [] } }),
  E('e-andre', 'Andre Wilson', 'Full-time', 'e-health', 7, [['p-cna', 23.6]], [['CNA Certification', 280], ['BLS', 160]], { supervisorId: 'u-nm' }),
  E('e-keisha', 'Keisha Brown', 'Part-time', 'e-health', 2, [['p-cna', 21.4]], [['CNA Certification', 300], ['BLS', 210]], { supervisorId: 'u-nm', preferences: { prefersNights: true, unavailableDays: [] } }),
  // Float pool
  E('e-fatima', 'Fatima Noor', 'Full-time', 'e-health', 5, [['p-frn', 52.2]], [...RN(330), ['ACLS', 190]], { supervisorId: 'u-nm' }),
  E('e-grace', 'Grace Kim', 'Full-time', 'e-health', 15, [['p-frn', 55.3], ['p-rn', 53.0, false]], [...RN(240), ['ACLS', 30]], { supervisorId: 'u-nm' }),
  E('e-daniel', 'Daniel Reyes', 'Part-time', 'e-health', 2, [['p-frn', 48.5]], [...RN(320), ['ACLS', 260]], { supervisorId: 'u-nm', language: 'es' }),
  // EMS
  E('e-sam', 'Sam Porter', 'Union', 'e-city', 18, [['p-pm', 41.2]], [['Paramedic License', 380], ['ACLS', 140]], { supervisorId: 'u-bc', fitness: [{ date: ago(6), fit: true }], title: 'Captain' }),
  E('e-nina', 'Nina Volkova', 'Union', 'e-city', 12, [['p-pm', 39.7]], [['Paramedic License', 220], ['ACLS', 55]], { supervisorId: 'u-bc', fitness: [{ date: ago(12), fit: true }] }),
  E('e-hannah', 'Hannah Brooks', 'Union', 'e-city', 6, [['p-pm', 37.9]], [['Paramedic License', 600], ['ACLS', 400]], { supervisorId: 'u-bc', fitness: [{ date: ago(41), fit: true }] }),
  E('e-eli', 'Eli Johnson', 'Union', 'e-city', 8, [['p-emt', 29.4]], [['EMT-B', 190]], { supervisorId: 'u-bc', fitness: [{ date: ago(3), fit: true }] }),
  E('e-chris', 'Chris Adeyemi', 'Union', 'e-city', 4, [['p-emt', 27.8]], [['EMT-B', 25]], { supervisorId: 'u-bc', fitness: [{ date: ago(9), fit: true }] }),
  E('e-jordan', 'Jordan Price', 'Union', 'e-city', 2, [['p-emt', 26.5]], [['EMT-B', 500]], { supervisorId: 'u-bc', fitness: [{ date: ago(15), fit: true }] }),
  // Aquatics
  E('e-olivia', 'Olivia Chen', 'Seasonal', 'e-city', 1, [['p-lg', 19.5]], [['Lifeguard Cert', 150], ['CPR/AED', 150]], { supervisorId: 'u-aq' }),
  E('e-jayden', 'Jayden Moore', 'Student', 'e-city', 0.5, [['p-lg', 17.25]], [['Lifeguard Cert', 300], ['CPR/AED', 300]], { supervisorId: 'u-aq', preferences: { prefersNights: false, unavailableDays: [1, 3] } }),
  E('e-mia', 'Mia Patel', 'Student', 'e-city', 1.5, [['p-lg', 17.75]], [['Lifeguard Cert', 200], ['CPR/AED', 18]], { supervisorId: 'u-aq', preferences: { prefersNights: false, unavailableDays: [0, 2] } }),
  E('e-sofia', 'Sofia Alvarez', 'Student', 'e-city', 1, [['p-lg', 17.5], ['p-pa', 16.0, false]], [['Lifeguard Cert', 90], ['CPR/AED', 90]], { supervisorId: 'u-aq', language: 'es' }),
  E('e-ben', 'Ben Carter', 'Part-time', 'e-city', 3, [['p-pa', 16.75]], [], { supervisorId: 'u-aq' }),
  E('e-noah', 'Noah Garcia', 'Seasonal', 'e-city', 1, [['p-pa', 16.5]], [], { supervisorId: 'u-aq' }),
  E('e-liam', "Liam O'Brien", 'Seasonal', 'e-city', 2, [['p-lg', 19.0]], [['Lifeguard Cert', 240], ['CPR/AED', 240]], { supervisorId: 'u-aq' }),
  E('e-emma', 'Emma Davis', 'Student', 'e-city', 0.8, [['p-lg', 17.25]], [['Lifeguard Cert', 280], ['CPR/AED', 280]], { supervisorId: 'u-aq', language: 'es' }),
  E('e-ava', 'Ava Thompson', 'Seasonal', 'e-city', 0.1, [['p-lg', 18.0]], [['Lifeguard Cert', 360], ['CPR/AED', 360]], {
    supervisorId: 'u-aq', status: 'Onboarding',
    checklist: [
      { task: 'Offer letter signed', done: true }, { task: 'I-9 & W-4 submitted', done: true },
      { task: 'Background check cleared', done: false }, { task: 'Lifeguard skills check', done: false }, { task: 'Uniform issued', done: false },
    ],
  }),
];

// ───────── Configuration (layered rules) ─────────
const rules: Rule[] = [
  { id: 'r-dbl', name: 'No overlapping shifts', layer: 'Federal', kind: 'doubleBooking', severity: 'block', enabled: true },
  { id: 'r-qual', name: 'Job assignment required', layer: 'Department', kind: 'qualification', severity: 'block', enabled: true },
  { id: 'r-cred', name: 'Licenses & certifications current', layer: 'State/Local', kind: 'credential', severity: 'block', enabled: true, citation: 'State Nurse Practice Act / EMS Code' },
  { id: 'r-rest', name: 'Minimum rest between shifts', layer: 'State/Local', kind: 'minRestHours', value: 8, severity: 'warn', enabled: true },
  { id: 'r-rest-cba', name: 'RNA CBA §14.3 rest period', layer: 'CBA/MOU', kind: 'minRestHours', value: 10, departmentId: 'd-ms', severity: 'block', enabled: true, citation: 'RNA Local 1199 CBA §14.3' },
  { id: 'r-len-ms', name: 'Nursing max consecutive hours', layer: 'State/Local', kind: 'maxShiftHours', value: 16, departmentId: 'd-ms', severity: 'block', enabled: true },
  { id: 'r-len-ems', name: 'EMS max tour length', layer: 'CBA/MOU', kind: 'maxShiftHours', value: 24, departmentId: 'd-ems', severity: 'block', enabled: true, citation: 'IAFF Local 2231 MOU Art. 9' },
  { id: 'r-student', name: 'Student workers: 20 h/week in term', layer: 'Worker status', kind: 'statusWeeklyCap', value: 20, workerType: 'Student', severity: 'block', enabled: true },
  { id: 'r-agency', name: 'Agency contract hours', layer: 'Worker status', kind: 'statusWeeklyCap', value: 48, workerType: 'Agency', severity: 'warn', enabled: true },
  { id: 'r-fatigue', name: 'Nursing fatigue: weekly hours ceiling', layer: 'Department', kind: 'maxWeeklyHours', value: 60, departmentId: 'd-ms', severity: 'warn', enabled: true },
  { id: 'r-fatigue-ems', name: 'Fatigue: EMS weekly ceiling', layer: 'CBA/MOU', kind: 'maxWeeklyHours', value: 96, departmentId: 'd-ems', severity: 'block', enabled: true },
  { id: 'r-ot', name: 'Overtime alert', layer: 'Federal', kind: 'overtimeAlert', severity: 'warn', enabled: true, citation: 'FLSA 29 U.S.C. §207' },
  { id: 'r-leave', name: 'Not on approved leave', layer: 'Department', kind: 'leave', severity: 'block', enabled: true },
  { id: 'r-ffd', name: 'Fitness-for-duty declaration', layer: 'CBA/MOU', kind: 'fitnessForDuty', value: 30, departmentId: 'd-ems', severity: 'block', enabled: true },
  { id: 'r-consec', name: 'Max consecutive days', layer: 'Department', kind: 'maxConsecutiveDays', value: 6, severity: 'warn', enabled: true },
  { id: 'r-unavail', name: 'Respect declared unavailability', layer: 'Worker status', kind: 'unavailability', severity: 'warn', enabled: true },
];

const baseConfig = (restCba: number): Config => ({
  rules: rules.map((r) => (r.id === 'r-rest-cba' ? { ...r, value: restCba } : { ...r })),
  pay: {
    dailyOT: 12, dailyDT: 16, weeklyOT: 40, otMultiplier: 1.5, dtMultiplier: 2,
    flsa7k: { enabled: true, departmentIds: ['d-ems'], periodDays: 28, threshold: 212 },
    nightDiff: { start: '19:00', end: '07:00', perHour: 3.0 }, weekendDiff: 2.0, holidayMultiplier: 1.5,
    holidays: [
      { date: `${YEAR}-01-01`, name: "New Year's Day" }, { date: `${YEAR}-07-04`, name: 'Independence Day' },
      { date: `${YEAR}-11-26`, name: 'Thanksgiving' }, { date: `${YEAR}-12-25`, name: 'Christmas Day' },
      { date: `${YEAR + 1}-01-01`, name: "New Year's Day" },
    ],
    premiums: [
      { code: 'CHG', name: 'Charge nurse premium', perHour: 2.5 },
      { code: 'PRE', name: 'Preceptor premium', perHour: 1.5 },
      { code: 'CALL', name: 'Call-back premium', perHour: 4.0 },
      { code: 'HAZ', name: 'Hazard premium', perHour: 3.25 },
    ],
    graceMinutes: 7, roundingMinutes: 15,
  },
  workflows: [
    { id: 'wf-ot', name: 'Overtime approval', trigger: 'overtime', condition: 'Shift creates hours above the OT threshold', steps: [{ role: 'supervisor', label: 'Supervisor review' }, { role: 'deptAdmin', label: 'Budget owner sign-off' }], enabled: true },
    { id: 'wf-leave', name: 'Leave request', trigger: 'leave', condition: 'Any leave request', steps: [{ role: 'supervisor', label: 'Supervisor approval' }], enabled: true },
    { id: 'wf-swap', name: 'Shift swap', trigger: 'swap', condition: 'Employee-initiated swap', steps: [{ role: 'supervisor', label: 'Supervisor approval' }], enabled: true },
    { id: 'wf-ovr', name: 'Hard-stop override review', trigger: 'override', condition: 'A blocking rule was overridden', steps: [{ role: 'deptAdmin', label: 'Compliance review' }], enabled: true },
  ],
  customFields: [
    { id: 'cf1', target: 'employee', label: 'Uniform size', type: 'select', options: ['XS', 'S', 'M', 'L', 'XL'], required: false },
    { id: 'cf2', target: 'employee', label: 'Union steward', type: 'checkbox', options: [], required: false },
    { id: 'cf3', target: 'leave', label: 'Covering colleague', type: 'text', options: [], required: false },
  ],
});

// ───────── Schedule generation (greedy draft with constraints) ─────────
interface Slot { positionId: string; start: string; end: string; pool: string[]; premiums?: string[]; grantId?: string; }
const plans: { deptId: string; slots: Slot[] }[] = [
  {
    deptId: 'd-ms', slots: [
      { positionId: 'p-rn', start: '07:00', end: '19:00', pool: ['e-maria', 'e-elena', 'e-james', 'e-priya', 'e-kevin', 'e-tom'], premiums: ['CHG'] },
      { positionId: 'p-rn', start: '07:00', end: '19:00', pool: ['e-james', 'e-priya', 'e-elena', 'e-kevin', 'e-tom', 'e-maria'] },
      { positionId: 'p-cna', start: '07:00', end: '19:00', pool: ['e-rosa', 'e-andre', 'e-marcus', 'e-carmen'] },
      { positionId: 'p-rn', start: '19:00', end: '07:00', pool: ['e-aisha', 'e-sarah', 'e-tom', 'e-kevin', 'e-elena'] },
      { positionId: 'p-cna', start: '19:00', end: '07:00', pool: ['e-linh', 'e-keisha', 'e-carmen', 'e-andre'] },
    ],
  },
  { deptId: 'd-fp', slots: [{ positionId: 'p-frn', start: '07:00', end: '19:00', pool: ['e-grace', 'e-fatima', 'e-daniel', 'e-james'] }] },
  {
    deptId: 'd-ems', slots: [
      { positionId: 'p-pm', start: '07:00', end: '07:00', pool: ['e-sam', 'e-nina', 'e-hannah'] },
      { positionId: 'p-emt', start: '07:00', end: '07:00', pool: ['e-eli', 'e-chris', 'e-jordan'], grantId: 'g-safer' },
    ],
  },
  {
    deptId: 'd-aq', slots: [
      { positionId: 'p-lg', start: '10:00', end: '18:00', pool: ['e-olivia', 'e-liam', 'e-jayden', 'e-mia'], grantId: 'g-youth' },
      { positionId: 'p-lg', start: '10:00', end: '18:00', pool: ['e-liam', 'e-mia', 'e-sofia', 'e-emma', 'e-olivia', 'e-jayden'], grantId: 'g-youth' },
      { positionId: 'p-pa', start: '09:00', end: '17:00', pool: ['e-noah', 'e-ben', 'e-sofia', 'e-rosa'] },
    ],
  },
];

const capFor = (e: Employee) => {
  if (e.entityId === 'e-city' && e.type === 'Union') return 72;
  return ({ 'Full-time': 40, 'Union': 40, 'Part-time': 24, 'Student': 16, 'Seasonal': 40, 'Agency': 36, 'Contract': 40, 'Substitute': 24 } as Record<string, number>)[e.type];
};

function generateShifts(): Shift[] {
  const shifts: Shift[] = [];
  let n = 0;
  const byEmp: Record<string, Shift[]> = {};
  const ok = (emp: Employee, sh: Shift) => {
    const mine = byEmp[emp.id] ?? [];
    const s = shiftStart(sh);
    const e = shiftEnd(sh);
    for (const x of mine) {
      const xs = shiftStart(x);
      const xe = shiftEnd(x);
      if (xs < e && xe > s) return false;
      const gap = xe <= s ? hoursBetween(xe, s) : hoursBetween(e, xs);
      if (gap < (sh.start === sh.end || x.start === x.end ? 24 : 11)) return false;
    }
    const ws = weekStartOf(sh.date);
    const wh = mine.filter((x) => weekStartOf(x.date) === ws).reduce((a, x) => a + shiftHours(x), 0);
    if (wh + shiftHours(sh) > capFor(emp)) return false;
    if (emp.preferences.unavailableDays.includes(dayOfWeek(sh.date))) return false;
    return true;
  };
  for (const w of [-1, 0, 1]) {
    for (const date of weekDays(addDays(W0, w * 7))) {
      const di = Math.round((atTime(date, '12:00').getTime() - atTime(W0, '12:00').getTime()) / 86400000) + 7;
      for (const plan of plans) {
        plan.slots.forEach((slot, si) => {
          const sh: Shift = {
            id: `sh-${++n}`, date, start: slot.start, end: slot.end, positionId: slot.positionId, employeeId: null,
            status: 'scheduled', bids: [], premiums: slot.premiums ?? [], grantId: slot.grantId,
          };
          const pool = slot.pool;
          const rot = plan.deptId === 'd-ems' ? di % pool.length : (di + si) % pool.length;
          for (let k = 0; k < pool.length; k++) {
            const emp = employees.find((e) => e.id === pool[(rot + k) % pool.length])!;
            if (ok(emp, sh)) { sh.employeeId = emp.id; (byEmp[emp.id] ??= []).push(sh); break; }
          }
          if (!sh.employeeId) { sh.status = 'open'; sh.openReason = 'Vacancy – unfilled in draft'; }
          shifts.push(sh);
        });
      }
    }
  }
  return shifts;
}

function generatePunches(shifts: Shift[]): Punch[] {
  const now = new Date();
  const methodFor: Record<string, PunchMethod> = { 'd-ms': 'Badge reader', 'd-fp': 'Kiosk badge', 'd-ems': 'Mobile GPS', 'd-aq': 'Kiosk PIN' };
  const out: Punch[] = [];
  for (const sh of shifts) {
    if (!sh.employeeId) continue;
    const st = shiftStart(sh);
    const en = shiftEnd(sh);
    if (st > now) continue;
    const r = hash01(sh.id);
    if (r < 0.025 && en < now) continue; // no-show
    let inOff = Math.round(hash01(sh.id + 'i') * 11) - 6;
    if (r > 0.94) inOff = 14 + Math.round(r * 10);
    const outOff = Math.round(hash01(sh.id + 'o') * 14) - 3;
    const pos = positions.find((p) => p.id === sh.positionId)!;
    const method = methodFor[pos.departmentId];
    const flags: string[] = [];
    if (method === 'Mobile GPS' && hash01(sh.id + 'g') > 0.85) flags.push('Outside geofence (212 m from Station 12)');
    const missingOut = r >= 0.025 && r < 0.05;
    out.push({
      id: `pu-${sh.id}`, employeeId: sh.employeeId, shiftId: sh.id,
      in: new Date(st.getTime() + inOff * 60000).toISOString(),
      out: en < now && !missingOut ? new Date(en.getTime() + outOff * 60000).toISOString() : null,
      method, location: method === 'Mobile GPS' ? '41.8902, -87.6401' : undefined, flags,
      offline: method === 'Mobile GPS' && hash01(sh.id + 'off') > 0.9,
    });
  }
  return out;
}

export function buildSeed(): State {
  const shifts = generateShifts();

  // Make the demo interesting: a sick call and an offered shift in the near future
  const futureMs = shifts.filter((s) => s.employeeId && s.positionId === 'p-rn' && s.date > T && s.start === '07:00');
  if (futureMs[0]) {
    const s = futureMs[0];
    const who = employees.find((e) => e.id === s.employeeId)!;
    s.employeeId = null; s.status = 'open'; s.openReason = `Sick call 05:42 – ${who.name}`;
    s.bids = [{ employeeId: 'e-grace', at: nowISO() }, { employeeId: 'e-james', at: nowISO() }];
  }
  const futureLg = shifts.filter((s) => s.employeeId && s.positionId === 'p-lg' && s.date > addDays(T, 1));
  if (futureLg[0]) {
    const s = futureLg[0];
    s.employeeId = null; s.status = 'offered'; s.openReason = 'Demand spike – swim meet'; s.offeredAt = nowISO();
    s.offeredTo = ['e-olivia', 'e-jayden', 'e-sofia'];
    s.bids = [{ employeeId: 'e-sofia', at: nowISO() }];
  }

  const punches = generatePunches(shifts);
  const pw = addDays(W0, -7);

  const timesheets = employees
    .filter((e) => e.assignments.length)
    .map((e) => {
      const ms = e.entityId === 'e-health';
      return {
        key: `${e.id}|${pw}`,
        supervisor: { by: e.supervisorId ?? 'u-admin', at: nowISO() },
        payroll: ms ? { by: 'u-pay', at: nowISO() } : undefined,
        locked: ms,
      };
    });

  const cfg2 = baseConfig(10);
  const state: State = {
    schemaVersion: 3,
    tenant: { id: 't-riverbend', name: 'Riverbend Public Services', plan: 'Enterprise', region: 'US-Central' },
    tenants: [
      { id: 't-riverbend', name: 'Riverbend Public Services', plan: 'Enterprise', region: 'US-Central' },
      { id: 't-lakeside', name: 'Lakeside County (sandbox)', plan: 'Enterprise', region: 'US-East' },
    ],
    environment: 'production',
    entities: [
      { id: 'e-health', name: 'Riverbend Health System', kind: 'Healthcare' },
      { id: 'e-city', name: 'City of Riverbend', kind: 'Local government' },
    ],
    departments, positions, employees, shifts, punches, timesheets,
    leaves: [], swaps: [], approvals: [], notifications: [], audit: [],
    grants: [
      { id: 'g-safer', name: 'FEMA SAFER staffing grant', code: 'SAFER-24-0117', budget: 180000, departmentIds: ['d-ems'], glAccount: '6200-GR-SAFER' },
      { id: 'g-youth', name: 'Youth Summer Employment Grant', code: 'YSE-2026', budget: 42000, departmentIds: ['d-aq'], glAccount: '7300-GR-YSE' },
    ],
    forecastDecisions: [],
    reports: [
      { id: 'rp1', name: 'Overtime by department', dimension: 'department', measure: 'otHours', departmentId: '', range: 'last4Weeks', chart: 'bar', schedule: { freq: 'Weekly', recipients: 'cfo@riverbend.example, hr@riverbend.example', format: 'PDF', nextRun: addDays(W0, 7) }, lastRun: addDays(W0, 0) },
      { id: 'rp2', name: 'Labor cost by position', dimension: 'position', measure: 'laborCost', departmentId: '', range: 'thisWeek', chart: 'bar' },
      { id: 'rp3', name: 'Open shifts by date', dimension: 'date', measure: 'openShifts', departmentId: '', range: 'next2Weeks', chart: 'table' },
    ],
    integrations: [
      { id: 'i-adp', name: 'ADP Workforce Now', category: 'Payroll', method: 'REST', status: 'Connected', lastSync: nowISO(), mapping: [{ from: 'REG', to: 'Regular Earnings' }, { from: 'OT15', to: 'Overtime' }, { from: 'DT20', to: 'Double Time' }, { from: 'NDIFF', to: 'Shift Diff 2' }], log: [{ at: nowISO(), ok: true, msg: 'Pay-code mapping validated (14 codes)' }] },
      { id: 'i-ukg', name: 'UKG Pro', category: 'Payroll', method: 'SOAP', status: 'Not configured', mapping: [], log: [] },
      { id: 'i-tyler', name: 'Tyler Munis', category: 'Payroll', method: 'SFTP', status: 'Connected', lastSync: nowISO(), mapping: [{ from: 'REG', to: '100' }, { from: 'OT15', to: '210' }, { from: 'DT20', to: '220' }], log: [{ at: nowISO(), ok: true, msg: 'sftp://munis.city.example/inbound — handshake OK' }] },
      { id: 'i-paychex', name: 'Paychex Flex', category: 'Payroll', method: 'REST', status: 'Not configured', mapping: [], log: [] },
      { id: 'i-workday', name: 'Workday HCM', category: 'HRIS', method: 'Event stream', status: 'Connected', lastSync: nowISO(), mapping: [{ from: 'Worker_ID', to: 'badge' }, { from: 'Job_Profile', to: 'position' }], log: [{ at: nowISO(), ok: true, msg: 'Worker sync: 3 updated, 0 errors' }] },
      { id: 'i-okta', name: 'Okta', category: 'Identity', method: 'SCIM', status: 'Connected', lastSync: nowISO(), mapping: [{ from: 'userName', to: 'email' }], log: [{ at: nowISO(), ok: true, msg: 'SCIM push: 0 changes' }] },
      { id: 'i-m365', name: 'Microsoft Teams / Outlook', category: 'Calendar', method: 'REST', status: 'Connected', lastSync: nowISO(), mapping: [{ from: 'shift', to: 'calendar event' }], log: [] },
      { id: 'i-twilio', name: 'SMS gateway', category: 'Messaging', method: 'REST', status: 'Connected', lastSync: nowISO(), mapping: [], log: [] },
      { id: 'i-clock', name: 'Physical time clocks (12 terminals)', category: 'Time clock', method: 'Event stream', status: 'Error', lastSync: addDays(T, -1) + 'T22:10:00.000Z', mapping: [], log: [{ at: nowISO(), ok: false, msg: 'Terminal TC-07 (Aquatics lobby) offline > 30 min' }] },
      { id: 'i-hooks', name: 'Outbound webhooks', category: 'BI', method: 'Webhook', status: 'Connected', mapping: [], log: [] },
      { id: 'i-pbi', name: 'Power BI dataset', category: 'BI', method: 'REST', status: 'Paused', mapping: [], log: [] },
    ],
    webhooks: [{ id: 'wh1', url: 'https://hooks.riverbend.example/shiftora', events: ['shift.offered', 'shift.awarded', 'timesheet.locked', 'payroll.exported'], active: true, secretLast4: '9f2c' }],
    apiKeys: [{ id: 'k1', name: 'Data warehouse (read-only)', created: ago(80), last4: 'x7Q2', scopes: ['read:schedule', 'read:time'] }],
    security: {
      sso: { enabled: true, protocol: 'SAML 2.0', idp: 'Okta', entityId: 'https://shiftora.example/saml/riverbend', enforce: false },
      mfa: { required: true, methods: ['Authenticator app', 'WebAuthn / passkey', 'SMS (fallback)'] },
      scim: { enabled: true, endpoint: 'https://api.shiftora.example/scim/v2/t-riverbend', tokenLast4: 'k2Lp' },
      sessionTimeoutMin: 30, ipAllowlist: '', dataResidency: 'US (Central)',
    },
    locale: { language: 'en', dateFormat: 'MM/DD/YYYY', currency: 'USD', timezone: 'America/Chicago', weekStartsOn: 'Monday' },
    permissions: {
      employee: [],
      supervisor: ['schedule.edit', 'schedule.publish', 'openshift.award', 'forecast.approve', 'time.approve', 'leave.approve', 'override', 'analytics.view'],
      deptAdmin: ['schedule.edit', 'schedule.publish', 'openshift.award', 'forecast.approve', 'time.approve', 'leave.approve', 'override', 'people.edit', 'rules.configure', 'analytics.view'],
      payroll: ['time.approve', 'payroll.export', 'analytics.view'],
      sysAdmin: ['schedule.edit', 'schedule.publish', 'openshift.award', 'forecast.approve', 'time.approve', 'leave.approve', 'override', 'people.edit', 'rules.configure', 'payroll.export', 'analytics.view', 'admin'],
    },
    releases: [
      { version: 1, effectiveDate: ago(120), releasedAt: ago(121) + 'T15:00:00.000Z', by: 'u-admin', note: 'Initial go-live configuration', config: baseConfig(8) },
      { version: 2, effectiveDate: ago(10), releasedAt: ago(14) + 'T16:30:00.000Z', by: 'u-admin', note: 'RNA CBA 2026 amendment: rest period 8 → 10 h', config: cfg2 },
    ],
    sandbox: JSON.parse(JSON.stringify(cfg2)),
    scheduleVersions: [],
    currentUserId: 'u-nm',
    activeEntityId: '',
  };

  // Published versions for last & current week
  for (const w of [pw, W0]) {
    for (const d of departments) {
      const we = addDays(w, 7);
      state.scheduleVersions.push({
        id: `sv-${d.id}-${w}`, weekStart: w, departmentId: d.id, version: 1, at: addDays(w, -10) + 'T17:00:00.000Z',
        by: 'u-nm', note: 'Initial publish',
        shifts: JSON.parse(JSON.stringify(shifts.filter((s) => s.date >= w && s.date < we && positions.find((p) => p.id === s.positionId)!.departmentId === d.id))),
      });
    }
  }

  // Leave requests
  const nwWed = addDays(W0, 9);
  state.leaves.push(
    { id: 'lv1', employeeId: 'e-priya', type: 'Vacation', start: nwWed, end: addDays(nwWed, 1), hoursPerDay: 12, intermittent: false, status: 'pending', reason: "Sister's wedding", requestedAt: ago(2) + 'T09:12:00.000Z', custom: { cf3: 'James Okafor' } },
    { id: 'lv2', employeeId: 'e-marcus', type: 'Sick', start: addDays(pw, 1), end: addDays(pw, 1), hoursPerDay: 12, intermittent: false, status: 'approved', reason: 'Flu', requestedAt: addDays(pw, 1) + 'T05:30:00.000Z', custom: {} },
    { id: 'lv3', employeeId: 'e-nina', type: 'FMLA', start: W0, end: addDays(W0, 34), hoursPerDay: 4, intermittent: true, status: 'pending', reason: 'Intermittent – family care (certification on file)', requestedAt: ago(1) + 'T14:00:00.000Z', custom: {} },
    { id: 'lv4', employeeId: 'e-olivia', type: 'Comp', start: addDays(T, 4), end: addDays(T, 4), hoursPerDay: 8, intermittent: false, status: 'denied', reason: 'Concert', requestedAt: ago(3) + 'T11:00:00.000Z', custom: {} },
  );
  const mkAp = (kind: 'leave' | 'swap' | 'overtime', refId: string, summary: string, by: string, dept: string) => {
    const wf = cfg2.workflows.find((w) => w.trigger === kind)!;
    const id = `ap-${refId}`;
    state.approvals.push({
      id, kind, refId, summary, requestedBy: by, departmentId: dept, createdAt: nowISO(), status: 'pending',
      steps: wf.steps.map((s, i) => ({ role: s.role, label: s.label, status: i === 0 ? 'pending' : 'waiting' })),
    });
    return id;
  };
  state.leaves[0].approvalId = mkAp('leave', 'lv1', `Priya Raman – Vacation ${nwWed} → ${addDays(nwWed, 1)}`, 'e-priya', 'd-ms');
  state.leaves[2].approvalId = mkAp('leave', 'lv3', 'Nina Volkova – FMLA intermittent (4 h/day)', 'e-nina', 'd-ems');

  // Swap request
  const eliShift = shifts.find((s) => s.employeeId === 'e-eli' && s.date > T);
  if (eliShift) {
    state.swaps.push({ id: 'sw1', shiftId: eliShift.id, fromId: 'e-eli', toId: 'e-jordan', status: 'pending', at: nowISO() });
    state.swaps[0].approvalId = mkAp('swap', 'sw1', `Swap ${eliShift.date} EMT tour: Eli Johnson → Jordan Price`, 'e-eli', 'd-ems');
  }

  // Overtime approval for first future shift that triggers OT
  for (const s of shifts) {
    if (!s.employeeId || s.date <= T) continue;
    const v = evaluate(state, cfg2, s, s.employeeId);
    if (v.some((x) => x.ruleId === 'r-ot')) {
      const emp = employees.find((e) => e.id === s.employeeId)!;
      const dept = positions.find((p) => p.id === s.positionId)!.departmentId;
      mkAp('overtime', s.id, `Overtime: ${emp.name} ${s.date} ${s.start}–${s.end}`, 'u-nm', dept);
      break;
    }
  }

  // Notifications & audit
  const n = (to: string, subject: string, body: string, kind: string, ch: string[] = ['in-app', 'push']) =>
    state.notifications.push({ id: `n-${state.notifications.length}`, at: nowISO(), to, channels: ch as never, subject, body, lang: 'en', kind, read: false });
  n('e-priya', 'Credential renewal reminder: BLS', 'Your BLS expires in 12 days. Upload your renewal to stay eligible for shifts.', 'credential', ['in-app', 'email']);
  n('e-kevin', 'Credential expired: BLS', 'Your BLS has expired. You cannot be assigned RN shifts until a renewal is uploaded.', 'credential', ['in-app', 'email', 'sms']);
  n('e-sofia', 'Turno abierto: Lifeguard', 'Riverside Aquatic Center necesita un/a Lifeguard. Responda para solicitarlo.', 'openShift', ['in-app', 'push', 'sms']);
  n('u-nm', 'Sick call received', 'An RN called out sick for an upcoming day shift. 2 bids received.', 'openShift');
  state.audit.push(
    { id: 'au1', at: nowISO(), actorId: 'u-nm', action: 'Schedule published', category: 'Schedule', detail: `4 West Med-Surg week of ${W0}` },
    { id: 'au2', at: nowISO(), actorId: 'u-admin', action: 'Configuration v2 released', category: 'Config', detail: 'RNA CBA 2026 amendment' },
    { id: 'au3', at: nowISO(), actorId: 'u-pay', action: 'Payroll export (ADP Workforce Now)', category: 'Payroll', detail: `Week of ${pw} · Riverbend Health System` },
  );
  return state;
}

export const SEED_INFO = { T, W0, atTime };
