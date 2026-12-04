import { useState } from 'react';
import { useStore } from '../store';
import { useDepts } from '../lib/hooks';
import { Badge, Card, Field, PageHead, Tabs, Toggle, download } from '../components/ui';
import { empById, posById, deptById } from '../lib/engine';
import { fmtDateTime, nowISO, shiftEnd, shiftStart, uid, relTime } from '../lib/dates';
import { tr } from '../i18n';
import type { Channel, Shift, State } from '../types';

export function buildICS(s: State, shifts: Shift[], calName: string) {
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Shiftora//Schedule//EN', `X-WR-CALNAME:${calName}`];
  for (const sh of shifts) {
    lines.push('BEGIN:VEVENT', `UID:${sh.id}@shiftora`, `DTSTAMP:${fmt(new Date())}`, `DTSTART:${fmt(shiftStart(sh))}`, `DTEND:${fmt(shiftEnd(sh))}`,
      `SUMMARY:${posById(s, sh.positionId).name} shift${sh.employeeId ? ` – ${empById(s, sh.employeeId)?.name}` : ' (open)'}`,
      `LOCATION:${deptById(s, posById(s, sh.positionId).departmentId).geofence.label}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

const CH_ICON: Record<Channel, string> = { 'in-app': '◉ in-app', push: '📱 push', sms: '✉ SMS', email: '@ email', calendar: '📅 calendar', teams: '💬 Teams' };

export default function Notifications() {
  const { s, me, can } = useStore();
  const [tab, setTab] = useState<'inbox' | 'log' | 'compose' | 'calendar' | 'templates'>('inbox');
  const isMgr = can('schedule.edit') || can('admin');
  const tabs = [{ id: 'inbox' as const, label: `Inbox (${s.notifications.filter((n) => n.to === me.id && !n.read).length})` }];
  if (isMgr) tabs.push({ id: 'log' as never, label: 'Delivery log' }, { id: 'compose' as never, label: 'Compose' }, { id: 'calendar' as never, label: 'Calendar sync' }, { id: 'templates' as never, label: 'Templates (multilingual)' });
  return (
    <div>
      <PageHead title="Notifications" sub="In-app messages, push, SMS for call-outs and emergencies, email, and Teams/Outlook calendar sync. Multilingual." />
      <Tabs value={tab} onChange={setTab} tabs={tabs} />
      {tab === 'inbox' && <Inbox />}
      {tab === 'log' && <Log />}
      {tab === 'compose' && <Compose />}
      {tab === 'calendar' && <CalendarSync />}
      {tab === 'templates' && <Templates />}
    </div>
  );
}

export function Inbox() {
  const { s, me, act } = useStore();
  const mine = s.notifications.filter((n) => n.to === me.id);
  return (
    <Card actions={<button className="btn small ghost" onClick={() => act('Marked all read', (d) => d.notifications.forEach((n) => { if (n.to === me.id) n.read = true; }), { silent: true })}>Mark all read</button>} title="My messages">
      <ul className="inbox">
        {mine.map((n) => (
          <li key={n.id} className={n.read ? '' : 'unread'} onClick={() => act('read', (d) => { d.notifications.find((x) => x.id === n.id)!.read = true; }, { silent: true })}>
            <div className="row between"><b>{n.subject}</b><span className="muted small">{relTime(n.at)}</span></div>
            <div>{n.body}</div>
            <div className="muted small">{n.channels.map((c) => CH_ICON[c]).join(' · ')}{n.lang !== 'en' && ` · ${n.lang.toUpperCase()}`}</div>
          </li>
        ))}
        {mine.length === 0 && <li className="muted">No messages.</li>}
      </ul>
    </Card>
  );
}

function Log() {
  const { s } = useStore();
  const [ch, setCh] = useState('');
  const [kind, setKind] = useState('');
  const kinds = Array.from(new Set(s.notifications.map((n) => n.kind)));
  const list = s.notifications.filter((n) => (!ch || n.channels.includes(ch as Channel)) && (!kind || n.kind === kind)).slice(0, 200);
  return (
    <>
      <div className="toolbar">
        <select value={ch} onChange={(e) => setCh(e.target.value)}><option value="">All channels</option>{Object.keys(CH_ICON).map((c) => <option key={c}>{c}</option>)}</select>
        <select value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All types</option>{kinds.map((k) => <option key={k}>{k}</option>)}</select>
        <span className="muted">{list.length} messages</span>
      </div>
      <table className="tbl">
        <thead><tr><th>Sent</th><th>To</th><th>Type</th><th>Subject</th><th>Channels</th><th>Lang</th><th>Status</th></tr></thead>
        <tbody>
          {list.map((n) => (
            <tr key={n.id}><td>{fmtDateTime(n.at)}</td><td>{empById(s, n.to)?.name}</td><td><Badge>{n.kind}</Badge></td><td>{n.subject}</td><td className="small">{n.channels.map((c) => CH_ICON[c]).join(' · ')}</td><td>{n.lang}</td><td>{n.read ? <Badge tone="green">read</Badge> : <Badge tone="blue">delivered</Badge>}</td></tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function Compose() {
  const { s, act, toast } = useStore();
  const depts = useDepts();
  const [dept, setDept] = useState(depts[0]?.id ?? '');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [chs, setChs] = useState<Record<Channel, boolean>>({ 'in-app': true, push: true, sms: false, email: true, calendar: false, teams: false });
  const recipients = s.employees.filter((e) => e.status !== 'Terminated' && e.assignments.some((a) => posById(s, a.positionId).departmentId === dept));
  return (
    <Card title="Message a team">
      <div className="form-grid">
        <Field label="Department"><select value={dept} onChange={(e) => setDept(e.target.value)}>{depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
        <Field label="Subject"><input value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
      </div>
      <Field label="Message"><textarea rows={4} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
      <div className="row gap wrap">{(Object.keys(chs) as Channel[]).filter((c) => c !== 'calendar').map((c) => <Toggle key={c} checked={chs[c]} onChange={(v) => setChs({ ...chs, [c]: v })} label={CH_ICON[c]} />)}</div>
      <p className="muted small">{recipients.length} recipients · {recipients.filter((r) => r.language === 'es').length} prefer Spanish</p>
      <button className="btn primary" disabled={!subject || !body} onClick={() => {
        act('Team message sent', (d) => {
          for (const r of recipients) d.notifications.unshift({ id: uid('n'), at: nowISO(), to: r.id, channels: (Object.keys(chs) as Channel[]).filter((c) => chs[c]), subject, body, lang: r.language, kind: 'message', read: false });
        }, { category: 'Notifications', detail: `${subject} → ${recipients.length}` });
        toast(`Sent to ${recipients.length} people`); setSubject(''); setBody('');
      }}>Send</button>
    </Card>
  );
}

function CalendarSync() {
  const { s } = useStore();
  const depts = useDepts();
  const m365 = s.integrations.find((i) => i.id === 'i-m365');
  return (
    <div className="grid2">
      <Card title="Microsoft Teams / Outlook">
        <p>Status: <Badge tone={m365?.status === 'Connected' ? 'green' : 'amber'}>{m365?.status}</Badge></p>
        <p className="muted small">Published shifts sync to each employee's Outlook calendar as events. Changes and removals update the event. Shift reminders post to the department's Teams channel.</p>
        <p className="small">Last sync: {m365?.lastSync ? new Date(m365.lastSync).toLocaleString() : '—'}</p>
      </Card>
      <Card title="iCalendar feeds (.ics)">
        <ul className="plain">
          {depts.map((d) => {
            const shifts = s.shifts.filter((x) => posById(s, x.positionId).departmentId === d.id);
            return <li key={d.id}>{d.name} <button className="link" onClick={() => download(`${d.name}.ics`, buildICS(s, shifts, d.name), 'text/calendar')}>download ({shifts.length} shifts)</button></li>;
          })}
        </ul>
      </Card>
    </div>
  );
}

function Templates() {
  const keys = ['openShift', 'awarded', 'leave', 'approval', 'swap', 'cred', 'published', 'changed', 'removed', 'ts', 'emergency'];
  const vars = { pos: 'RN', date: 'Dec 12', start: '07:00', end: '19:00', dept: '4 West Med-Surg', type: 'Vacation', status: 'approved', summary: 'Overtime: Maria Santos', step: 'Supervisor review', cred: 'BLS', days: 12, count: 3, msg: 'Report for coverage', };
  return (
    <table className="tbl">
      <thead><tr><th>Template</th><th>English</th><th>Español</th></tr></thead>
      <tbody>
        {keys.map((k) => (
          <tr key={k}>
            <td><code>{k}</code></td>
            <td><b>{tr('en', `n.${k}.subject`, vars)}</b><div className="small">{tr('en', `n.${k}.body`, vars)}</div></td>
            <td><b>{tr('es', `n.${k}.subject`, vars)}</b><div className="small">{tr('es', `n.${k}.body`, vars)}</div></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
