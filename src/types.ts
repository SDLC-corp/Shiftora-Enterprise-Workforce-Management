// ───────── Core domain model for the Shiftora MVP ─────────

export type WorkerType =
  | 'Full-time' | 'Part-time' | 'Seasonal' | 'Student'
  | 'Union' | 'Contract' | 'Agency' | 'Substitute';

export const WORKER_TYPES: WorkerType[] = [
  'Full-time', 'Part-time', 'Seasonal', 'Student', 'Union', 'Contract', 'Agency', 'Substitute',
];

export type RoleKey = 'employee' | 'supervisor' | 'deptAdmin' | 'payroll' | 'sysAdmin';

export const ROLE_LABEL: Record<RoleKey, string> = {
  employee: 'Employee',
  supervisor: 'Supervisor / Manager',
  deptAdmin: 'Department Admin',
  payroll: 'Payroll',
  sysAdmin: 'System Admin',
};

export type Permission =
  | 'schedule.edit' | 'schedule.publish' | 'openshift.award' | 'forecast.approve'
  | 'time.approve' | 'leave.approve' | 'override' | 'people.edit'
  | 'rules.configure' | 'payroll.export' | 'analytics.view' | 'admin';

export const ALL_PERMISSIONS: Permission[] = [
  'schedule.edit', 'schedule.publish', 'openshift.award', 'forecast.approve',
  'time.approve', 'leave.approve', 'override', 'people.edit',
  'rules.configure', 'payroll.export', 'analytics.view', 'admin',
];

export type DeptKind = 'Hospital' | 'Fire/EMS' | 'Parks' | 'Dining';
export type OrderingMode = 'seniority' | 'qualification' | 'preference' | 'rotation';

export interface Entity { id: string; name: string; kind: string; }

export interface DemandEvent { date: string; label: string; uplift: number; }

export interface Department {
  id: string;
  entityId: string;
  division: string;
  name: string;
  kind: DeptKind;
  costCenter: string;
  glAccount: string;
  minStaff: { day: number; night: number };
  demandDriver: string;
  demandBase: number;
  unitsPerStaff: number;
  budgetWeekly: number;
  orderingMode: OrderingMode;
  geofence: { label: string; lat: number; lng: number; radiusM: number };
  ipAllow: string;
  events: DemandEvent[];
}

export interface Position {
  id: string;
  departmentId: string;
  name: string;
  requiredCreds: string[];
  union?: string;
}

export interface Assignment { id: string; positionId: string; payRate: number; primary: boolean; }
export interface Credential { name: string; number: string; expires: string; }

export type LeaveType = 'Vacation' | 'Sick' | 'Comp' | 'Parental' | 'FMLA';
export const LEAVE_TYPES: LeaveType[] = ['Vacation', 'Sick', 'Comp', 'Parental', 'FMLA'];

export type EmpStatus = 'Active' | 'Onboarding' | 'Offboarding' | 'Terminated';
export type Lang = 'en' | 'es';

export interface Employee {
  id: string;
  badge: string;
  pin: string;
  name: string;
  email: string;
  phone: string;
  type: WorkerType;
  status: EmpStatus;
  hireDate: string;
  seniorityDate: string;
  supervisorId?: string;
  title?: string;
  assignments: Assignment[];
  credentials: Credential[];
  balances: Record<LeaveType, number>;
  accrual: Record<LeaveType, number>; // hours per pay period
  preferences: { prefersNights: boolean; maxHours?: number; unavailableDays: number[] };
  language: Lang;
  notify: { push: boolean; sms: boolean; email: boolean };
  custom: Record<string, string>;
  checklist: { task: string; done: boolean }[];
  fitness: { date: string; fit: boolean; note?: string }[];
  lastCalloutAt?: string;
  role: RoleKey;
  scopeDeptIds: string[]; // delegated admin / supervisor scope (empty = all)
  entityId: string;
}

export type ShiftStatus = 'scheduled' | 'open' | 'offered';

export interface Shift {
  id: string;
  date: string;
  start: string;
  end: string;
  positionId: string;
  employeeId: string | null;
  status: ShiftStatus;
  openReason?: string;
  bids: { employeeId: string; at: string }[];
  offeredAt?: string;
  offeredTo?: string[];
  premiums: string[];
  grantId?: string;
  note?: string;
  otApproved?: boolean;
  override?: { by: string; reason: string; at: string; rules: string[] };
}

export type PunchMethod =
  | 'Web clock' | 'Mobile GPS' | 'Kiosk badge' | 'Kiosk QR' | 'Kiosk PIN'
  | 'Time clock' | 'Badge reader' | 'Biometric';
export const PUNCH_METHODS: PunchMethod[] = [
  'Web clock', 'Mobile GPS', 'Kiosk badge', 'Kiosk QR', 'Kiosk PIN', 'Time clock', 'Badge reader', 'Biometric',
];

export interface Punch {
  id: string;
  employeeId: string;
  shiftId: string | null;
  in: string;
  out: string | null;
  method: PunchMethod;
  location?: string;
  flags: string[];
  offline?: boolean;
  edited?: { by: string; at: string; reason: string };
}

export interface TimesheetStatus {
  key: string; // `${employeeId}|${weekStart}`
  supervisor?: { by: string; at: string };
  payroll?: { by: string; at: string };
  locked: boolean;
}

export interface LeaveRequest {
  id: string;
  employeeId: string;
  type: LeaveType;
  start: string;
  end: string;
  hoursPerDay: number;
  intermittent: boolean;
  status: 'pending' | 'approved' | 'denied' | 'cancelled';
  reason: string;
  requestedAt: string;
  custom: Record<string, string>;
  approvalId?: string;
}

export interface SwapRequest {
  id: string;
  shiftId: string;
  fromId: string;
  toId: string;
  status: 'pending' | 'approved' | 'denied';
  at: string;
  approvalId?: string;
}

// ───────── Rules / configuration (no-code, versioned) ─────────

export type RuleKind =
  | 'doubleBooking' | 'qualification' | 'credential' | 'minRestHours' | 'maxShiftHours'
  | 'maxWeeklyHours' | 'statusWeeklyCap' | 'overtimeAlert' | 'leave' | 'fitnessForDuty'
  | 'maxConsecutiveDays' | 'unavailability';

export const RULE_KIND_LABEL: Record<RuleKind, string> = {
  doubleBooking: 'No overlapping shifts',
  qualification: 'Must hold the job assignment',
  credential: 'Required credentials current',
  minRestHours: 'Minimum rest between shifts (h)',
  maxShiftHours: 'Maximum shift length (h)',
  maxWeeklyHours: 'Maximum hours per week (h)',
  statusWeeklyCap: 'Worker-status weekly cap (h)',
  overtimeAlert: 'Overtime alert',
  leave: 'Not on approved leave',
  fitnessForDuty: 'Fitness-for-duty declared within (days)',
  maxConsecutiveDays: 'Maximum consecutive days',
  unavailability: 'Respect declared unavailability',
};

export const RULE_KIND_HAS_VALUE: Record<RuleKind, boolean> = {
  doubleBooking: false, qualification: false, credential: false, minRestHours: true,
  maxShiftHours: true, maxWeeklyHours: true, statusWeeklyCap: true, overtimeAlert: false,
  leave: false, fitnessForDuty: true, maxConsecutiveDays: true, unavailability: false,
};

export type RuleLayer = 'Federal' | 'State/Local' | 'CBA/MOU' | 'Worker status' | 'Department';
export const RULE_LAYERS: RuleLayer[] = ['Federal', 'State/Local', 'CBA/MOU', 'Worker status', 'Department'];

export interface Rule {
  id: string;
  name: string;
  layer: RuleLayer;
  kind: RuleKind;
  value?: number;
  workerType?: WorkerType;
  departmentId?: string;
  severity: 'warn' | 'block';
  enabled: boolean;
  citation?: string;
}

export interface Premium { code: string; name: string; perHour: number; }

export interface PayRules {
  dailyOT: number | null;
  dailyDT: number | null;
  weeklyOT: number;
  otMultiplier: number;
  dtMultiplier: number;
  flsa7k: { enabled: boolean; departmentIds: string[]; periodDays: number; threshold: number };
  nightDiff: { start: string; end: string; perHour: number };
  weekendDiff: number;
  holidayMultiplier: number;
  holidays: { date: string; name: string }[];
  premiums: Premium[];
  graceMinutes: number;
  roundingMinutes: number;
}

export interface WorkflowStep { role: RoleKey; label: string; }
export type WorkflowTrigger = 'overtime' | 'leave' | 'swap' | 'override' | 'forecast';

export interface Workflow {
  id: string;
  name: string;
  trigger: WorkflowTrigger;
  condition: string;
  steps: WorkflowStep[];
  enabled: boolean;
}

export interface CustomField {
  id: string;
  target: 'employee' | 'leave';
  label: string;
  type: 'text' | 'select' | 'date' | 'checkbox';
  options: string[];
  required: boolean;
}

export interface Config {
  rules: Rule[];
  pay: PayRules;
  workflows: Workflow[];
  customFields: CustomField[];
}

export interface Release {
  version: number;
  effectiveDate: string;
  releasedAt: string;
  by: string;
  note: string;
  config: Config;
}

// ───────── Approvals, notifications, audit ─────────

export interface ApprovalStep { role: RoleKey; label: string; status: 'pending' | 'approved' | 'denied' | 'waiting'; by?: string; at?: string; comment?: string; }

export interface Approval {
  id: string;
  kind: WorkflowTrigger;
  refId: string;
  summary: string;
  requestedBy: string;
  departmentId?: string;
  createdAt: string;
  status: 'pending' | 'approved' | 'denied';
  steps: ApprovalStep[];
}

export type Channel = 'in-app' | 'push' | 'sms' | 'email' | 'calendar' | 'teams';

export interface Notification {
  id: string;
  at: string;
  to: string; // employee id
  channels: Channel[];
  subject: string;
  body: string;
  lang: Lang;
  kind: string;
  read: boolean;
}

export interface AuditEntry { id: string; at: string; actorId: string; action: string; detail?: string; category: string; }

// ───────── Labor cost / grants / forecasting ─────────

export interface Grant {
  id: string;
  name: string;
  code: string;
  budget: number;
  departmentIds: string[];
  glAccount: string;
}

export interface ForecastDecision { key: string; status: 'approved' | 'dismissed'; by: string; at: string; recommended: number; }

// ───────── Analytics ─────────

export type ReportDimension = 'department' | 'position' | 'employee' | 'workerType' | 'date' | 'entity';
export type ReportMeasure = 'scheduledHours' | 'workedHours' | 'otHours' | 'laborCost' | 'openShifts' | 'shiftCount' | 'leaveHours';

export interface SavedReport {
  id: string;
  name: string;
  dimension: ReportDimension;
  measure: ReportMeasure;
  departmentId: string; // '' = all
  range: 'thisWeek' | 'lastWeek' | 'next2Weeks' | 'last4Weeks';
  chart: 'bar' | 'table';
  schedule?: { freq: 'Daily' | 'Weekly' | 'Monthly'; recipients: string; format: 'PDF' | 'CSV' | 'Excel'; nextRun: string };
  lastRun?: string;
}

// ───────── Admin ─────────

export interface Integration {
  id: string;
  name: string;
  category: 'Payroll' | 'HRIS' | 'Calendar' | 'Identity' | 'Time clock' | 'Messaging' | 'BI';
  method: 'REST' | 'SOAP' | 'SFTP' | 'Webhook' | 'SCIM' | 'Event stream';
  status: 'Connected' | 'Not configured' | 'Error' | 'Paused';
  lastSync?: string;
  mapping: { from: string; to: string }[];
  log: { at: string; ok: boolean; msg: string }[];
}

export interface Webhook { id: string; url: string; events: string[]; active: boolean; secretLast4: string; }
export interface ApiKey { id: string; name: string; created: string; last4: string; scopes: string[]; }

export interface Security {
  sso: { enabled: boolean; protocol: 'SAML 2.0' | 'OIDC'; idp: string; entityId: string; enforce: boolean };
  mfa: { required: boolean; methods: string[] };
  scim: { enabled: boolean; endpoint: string; tokenLast4: string };
  sessionTimeoutMin: number;
  ipAllowlist: string;
  dataResidency: string;
}

export interface Locale {
  language: Lang;
  dateFormat: 'MM/DD/YYYY' | 'DD/MM/YYYY' | 'YYYY-MM-DD';
  currency: 'USD' | 'EUR' | 'GBP' | 'CAD';
  timezone: string;
  weekStartsOn: 'Monday';
}

export interface ScheduleVersion {
  id: string;
  weekStart: string;
  departmentId: string;
  version: number;
  at: string;
  by: string;
  note: string;
  shifts: Shift[];
}

export interface Tenant { id: string; name: string; plan: string; region: string; }

export interface State {
  schemaVersion: number;
  tenant: Tenant;
  tenants: Tenant[];
  environment: 'production' | 'sandbox';
  entities: Entity[];
  departments: Department[];
  positions: Position[];
  employees: Employee[];
  shifts: Shift[];
  punches: Punch[];
  timesheets: TimesheetStatus[];
  leaves: LeaveRequest[];
  swaps: SwapRequest[];
  approvals: Approval[];
  notifications: Notification[];
  audit: AuditEntry[];
  grants: Grant[];
  forecastDecisions: ForecastDecision[];
  reports: SavedReport[];
  integrations: Integration[];
  webhooks: Webhook[];
  apiKeys: ApiKey[];
  security: Security;
  locale: Locale;
  permissions: Record<RoleKey, Permission[]>;
  releases: Release[];
  sandbox: Config;
  scheduleVersions: ScheduleVersion[];
  currentUserId: string;
  activeEntityId: string; // '' = all entities
  lastAccrualRun?: string;
}
