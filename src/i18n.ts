import type { Lang } from './types';

type Dict = Record<string, string>;

const en: Dict = {
  dashboard: 'Dashboard', schedule: 'Schedule', openShifts: 'Open shifts', forecast: 'Forecast',
  time: 'Time & attendance', leave: 'Leave & PTO', people: 'People', approvals: 'Approvals',
  rules: 'Rules & config', laborCost: 'Labor cost', payroll: 'Payroll prep', analytics: 'Analytics',
  notifications: 'Notifications', admin: 'Administration', myHome: 'Home', mySchedule: 'My schedule',
  myTime: 'Clock & timesheet', myLeave: 'My leave', myOpen: 'Pick up shifts', myProfile: 'My profile',
  goodMorning: 'Good morning', goodAfternoon: 'Good afternoon', goodEvening: 'Good evening',
  nextShift: 'Next shift', noShift: 'No upcoming shifts', clockIn: 'Clock in', clockOut: 'Clock out',
  clockedInSince: 'Clocked in since', bid: 'Bid', withdraw: 'Withdraw bid', requestLeave: 'Request leave',
  swap: 'Request swap', balances: 'Balances', hoursThisWeek: 'Hours this week', upcoming: 'Upcoming shifts',
  available: 'Available shifts', fitness: 'Fitness-for-duty declaration', declareFit: 'I am fit for duty',
  addCalendar: 'Add to calendar (.ics)', manager: 'Manager', employeeView: 'Employee',
  'n.openShift.subject': 'Open shift available: {pos} {date}',
  'n.openShift.body': '{dept} needs a {pos} on {date} {start}–{end}. Reply or tap to bid.',
  'n.awarded.subject': 'Shift awarded: {date} {start}',
  'n.awarded.body': 'You were awarded the {pos} shift on {date} {start}–{end} at {dept}.',
  'n.leave.subject': 'Leave request {status}',
  'n.leave.body': 'Your {type} leave {start} → {end} was {status}.',
  'n.approval.subject': 'Approval needed: {summary}',
  'n.approval.body': '{summary}. Step: {step}.',
  'n.swap.subject': 'Shift swap {status}',
  'n.swap.body': 'Swap of {date} {start} shift was {status}.',
  'n.cred.subject': 'Credential renewal reminder: {cred}',
  'n.cred.body': 'Your {cred} expires on {date} ({days} days). Upload your renewal to stay eligible for shifts.',
  'n.published.subject': 'Schedule published: week of {date}',
  'n.published.body': '{dept} schedule for the week of {date} is published. You have {count} shifts.',
  'n.changed.subject': 'Your shift changed: {date}',
  'n.changed.body': 'Your {pos} shift on {date} is now {start}–{end}.',
  'n.removed.subject': 'Shift removed: {date}',
  'n.removed.body': 'You are no longer scheduled for {pos} on {date} {start}–{end}.',
  'n.ts.subject': 'Timesheet {status}',
  'n.ts.body': 'Your timesheet for the week of {date} was {status}.',
  'n.emergency.subject': 'URGENT call-out: {dept}',
  'n.emergency.body': '{msg}',
};

const es: Dict = {
  dashboard: 'Panel', schedule: 'Horario', openShifts: 'Turnos abiertos', forecast: 'Pronóstico',
  time: 'Tiempo y asistencia', leave: 'Permisos y PTO', people: 'Personal', approvals: 'Aprobaciones',
  rules: 'Reglas y config.', laborCost: 'Costo laboral', payroll: 'Preparar nómina', analytics: 'Analítica',
  notifications: 'Notificaciones', admin: 'Administración', myHome: 'Inicio', mySchedule: 'Mi horario',
  myTime: 'Reloj y hoja de horas', myLeave: 'Mis permisos', myOpen: 'Tomar turnos', myProfile: 'Mi perfil',
  goodMorning: 'Buenos días', goodAfternoon: 'Buenas tardes', goodEvening: 'Buenas noches',
  nextShift: 'Próximo turno', noShift: 'Sin turnos próximos', clockIn: 'Marcar entrada', clockOut: 'Marcar salida',
  clockedInSince: 'Entrada desde', bid: 'Solicitar', withdraw: 'Retirar solicitud', requestLeave: 'Solicitar permiso',
  swap: 'Solicitar cambio', balances: 'Saldos', hoursThisWeek: 'Horas esta semana', upcoming: 'Próximos turnos',
  available: 'Turnos disponibles', fitness: 'Declaración de aptitud', declareFit: 'Estoy apto para el servicio',
  addCalendar: 'Agregar al calendario (.ics)', manager: 'Gerente', employeeView: 'Empleado',
  'n.openShift.subject': 'Turno abierto: {pos} {date}',
  'n.openShift.body': '{dept} necesita un/a {pos} el {date} {start}–{end}. Responda para solicitarlo.',
  'n.awarded.subject': 'Turno asignado: {date} {start}',
  'n.awarded.body': 'Se le asignó el turno de {pos} el {date} {start}–{end} en {dept}.',
  'n.leave.subject': 'Solicitud de permiso {status}',
  'n.leave.body': 'Su permiso de {type} {start} → {end} fue {status}.',
  'n.approval.subject': 'Aprobación requerida: {summary}',
  'n.approval.body': '{summary}. Paso: {step}.',
  'n.swap.subject': 'Cambio de turno {status}',
  'n.swap.body': 'El cambio del turno {date} {start} fue {status}.',
  'n.cred.subject': 'Recordatorio de renovación: {cred}',
  'n.cred.body': 'Su {cred} vence el {date} ({days} días). Suba la renovación para seguir siendo elegible.',
  'n.published.subject': 'Horario publicado: semana del {date}',
  'n.published.body': 'El horario de {dept} para la semana del {date} está publicado. Tiene {count} turnos.',
  'n.changed.subject': 'Su turno cambió: {date}',
  'n.changed.body': 'Su turno de {pos} el {date} ahora es {start}–{end}.',
  'n.removed.subject': 'Turno eliminado: {date}',
  'n.removed.body': 'Ya no está programado/a como {pos} el {date} {start}–{end}.',
  'n.ts.subject': 'Hoja de horas {status}',
  'n.ts.body': 'Su hoja de horas de la semana del {date} fue {status}.',
  'n.emergency.subject': 'URGENTE: llamado {dept}',
  'n.emergency.body': '{msg}',
};

const dicts: Record<Lang, Dict> = { en, es };

const statusEs: Record<string, string> = {
  approved: 'aprobado', denied: 'rechazado', pending: 'pendiente', cancelled: 'cancelado', locked: 'bloqueado',
};

export function tr(lang: Lang, key: string, vars: Record<string, string | number> = {}) {
  let s = dicts[lang][key] ?? dicts.en[key] ?? key;
  for (const [k, v] of Object.entries(vars)) {
    const val = lang === 'es' && k === 'status' ? (statusEs[String(v)] ?? String(v)) : String(v);
    s = s.split(`{${k}}`).join(val);
  }
  return s;
}
