import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { Badge, Field, Modal, Toggle, ViolationList, download } from '../components/ui';
import { deptOfShift, evaluate, hasBlock, hoursInWeek, posById, punchHours, toLocalDate, empById } from '../lib/engine';
import { addDays, diffDays, fmtLong, fmtShort, fmtTime, nowISO, round1, shiftEnd, today, uid, weekStartOf, fmtDow } from '../lib/dates';
import { audit, notify, shiftVars, startApproval } from '../lib/actions';
import { doPunch } from './TimeAttendance';
import { LeaveForm } from './Leave';
import { buildICS, Inbox } from './Notifications';
import { LEAVE_TYPES, type Shift } from '../types';

type Tab = 'home' | 'schedule' | 'open' | 'clock' | 'leave' | 'profile';

export default function EmployeePortal() {
  const { t, me } = useStore();
  const [tab, setTab] = useState<Tab>('home');
  const [frame, setFrame] = useState(true);
  const tabs: { id: Tab; icon: string; label: string }[] = [
    { id: 'home', icon: '⌂', label: t('myHome') }, { id: 'schedule', icon: '▦', label: t('mySchedule') },
    { id: 'open', icon: '◎', label: t('myOpen') }, { id: 'clock', icon: '◷', label: t('myTime') },
    { id: 'leave', icon: '☂', label: t('myLeave') }, { id: 'profile', icon: '☺', label: t('myProfile') },
  ];
  return (
    <div className="portal-wrap">
      <div className="portal-switch"><Toggle checked={frame} onChange={setFrame} label="Mobile app preview (iOS / Android)" /><span className="muted small">Signed in as {me.name} · {me.type} · {me.language === 'es' ? 'Español' : 'English'}</span></div>
      <div className={frame ? 'phone' : 'portal-web'}>
        {frame && <div className="phone-notch"><span>{new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span><span>●●● 5G ▮</span></div>}
        <div className="portal-body">
          {tab === 'home' && <Home go={setTab} />}
          {tab === 'schedule' && <MySchedule />}
          {tab === 'open' && <PickUp />}
          {tab === 'clock' && <Clock />}
          {tab === 'leave' && <MyLeave />}
          {tab === 'profile' && <MyProfile />}
        </div>
        <nav className="portal-nav">
          {tabs.map((x) => <button key={x.id} className={tab === x.id ? 'active' : ''} onClick={() => setTab(x.id)}><span>{x.icon}</span><small>{x.label}</small></button>)}
        </nav>
      </div>
    </div>
  );
}

function useMine() {
  const { s, me } = useStore();
  return s.shifts.filter((x) => x.employeeId === me.id && shiftEnd(x) > new Date()).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
}

function Home({ go }: { go: (t: Tab) => void }) {
  const { s, me, t } = useStore();
  const mine = useMine();
  const next = mine[0];
  const h = new Date().getHours();
  const open = s.punches.find((p) => p.employeeId === me.id && !p.out);
  const wk = hoursInWeek(s, me.id, weekStartOf(today()));
  const exp = me.credentials.filter((c) => diffDays(today(), c.expires) <= 30);
  const openCount = s.shifts.filter((x) => !x.employeeId && x.date >= today() && me.assignments.some((a) => a.positionId === x.positionId)).length;
  return (
    <>
      <h2 className="greet">{t(h < 12 ? 'goodMorning' : h < 18 ? 'goodAfternoon' : 'goodEvening')}, {me.name.split(' ')[0]}</h2>
      <div className="m-card hero">
        <div className="muted small">{t('nextShift')}</div>
        {next ? <>
          <div className="big">{fmtLong(next.date, me.language)}</div>
          <div>{next.start}–{next.end} · {posById(s, next.positionId).name}</div>
          <div className="muted small">{deptOfShift(s, next).name} · {deptOfShift(s, next).geofence.label}</div>
        </> : <div>{t('noShift')}</div>}
      </div>
      <div className="m-row">
        <button className="m-tile" onClick={() => go('clock')}><b>{open ? `${t('clockedInSince')} ${fmtTime(open.in)}` : t('clockIn')}</b><span>◷</span></button>
        <div className="m-tile"><b>{round1(wk)} h</b><span>{t('hoursThisWeek')}</span></div>
      </div>
      <div className="m-row">
        <button className="m-tile" onClick={() => go('open')}><b>{openCount}</b><span>{t('available')}</span></button>
        <div className="m-tile"><b>{round1(me.balances.Vacation)} h</b><span>Vacation</span></div>
      </div>
      {exp.map((c) => <div key={c.name} className={`m-card ${c.expires < today() ? 'bad' : 'warn'}`}>⚠ {c.name} {c.expires < today() ? 'expired' : 'expires'} {c.expires}. <button className="link" onClick={() => go('profile')}>Upload renewal</button></div>)}
      <Inbox />
    </>
  );
}

function MySchedule() {
  const { s, cfg, me, t, act, toast } = useStore();
  const mine = useMine();
  const [swap, setSwap] = useState<Shift | null>(null);
  const [to, setTo] = useState('');
  const colleagues = swap ? s.employees.filter((e) => e.id !== me.id && e.status === 'Active' && e.assignments.some((a) => a.positionId === swap.positionId)) : [];
  const v = swap && to ? evaluate(s, cfg, swap, to) : [];
  const pendingSwaps = s.swaps.filter((x) => x.fromId === me.id || x.toId === me.id);
  return (
    <>
      <div className="row between"><h3>{t('upcoming')}</h3><button className="btn tiny" onClick={() => download('my-shifts.ics', buildICS(s, mine, `${me.name} – Shiftora`), 'text/calendar')}>{t('addCalendar')}</button></div>
      {mine.length === 0 && <p className="muted">{t('noShift')}</p>}
      {mine.map((x) => (
        <div key={x.id} className="m-card shift">
          <div className="m-date"><b>{fmtDow(x.date, me.language)}</b><span>{x.date.slice(8)}</span></div>
          <div className="grow">
            <b>{x.start}–{x.end}</b> · {posById(s, x.positionId).name}
            <div className="muted small">{deptOfShift(s, x).name}{x.premiums.length > 0 && ` · ${x.premiums.join(', ')}`}</div>
            <div className="row gap-s">
              <button className="link small" onClick={() => { setSwap(x); setTo(''); }}>{t('swap')}</button>
              <button className="link small" onClick={() => {
                if (!confirm('Call in sick for this shift? Your manager will be notified and it will be posted as an open shift.')) return;
                act('Sick call (self-service)', (d) => {
                  const sh = d.shifts.find((y) => y.id === x.id)!;
                  sh.employeeId = null; sh.status = 'open'; sh.bids = []; sh.openReason = `Sick call ${fmtTime(new Date())} – ${me.name}`;
                  d.leaves.push({ id: uid('lv'), employeeId: me.id, type: 'Sick', start: x.date, end: x.date, hoursPerDay: 0, intermittent: false, status: 'approved', reason: 'Self-reported sick call', requestedAt: nowISO(), custom: {} });
                  const mgrs = d.employees.filter((e) => e.role === 'supervisor' && e.scopeDeptIds.includes(deptOfShift(d, sh).id)).map((e) => e.id);
                  notify(d, mgrs, 'approval', { summary: `Sick call: ${me.name} ${x.date} ${x.start}`, step: 'Fill open shift' }, 'openShift', ['sms']);
                }, { category: 'Open shifts', detail: `${me.name} ${x.date}` });
                toast('Sick call recorded. Your manager was notified.');
              }}>Call in sick</button>
            </div>
          </div>
        </div>
      ))}
      {pendingSwaps.length > 0 && <><h4>Swap requests</h4>{pendingSwaps.map((x) => { const sh = s.shifts.find((y) => y.id === x.shiftId); return <div key={x.id} className="m-card small">{sh?.date} {sh?.start}: {empById(s, x.fromId)?.name} → {empById(s, x.toId)?.name} <Badge tone={x.status === 'approved' ? 'green' : x.status === 'denied' ? 'red' : 'amber'}>{x.status}</Badge></div>; })}</>}
      {swap && (
        <Modal title={t('swap')} onClose={() => setSwap(null)} footer={<button className="btn primary" disabled={!to || hasBlock(v)} onClick={() => {
          act('Swap requested', (d) => {
            const sw = { id: uid('sw'), shiftId: swap.id, fromId: me.id, toId: to, status: 'pending' as const, at: nowISO() };
            d.swaps.push(sw);
            const ap = startApproval(d, cfg, 'swap', sw.id, `Swap ${swap.date} ${posById(d, swap.positionId).name}: ${me.name} → ${empById(d, to)!.name}`, me.id, deptOfShift(d, swap).id);
            if (ap) d.swaps[d.swaps.length - 1].approvalId = ap.id;
            else { d.shifts.find((y) => y.id === swap.id)!.employeeId = to; d.swaps[d.swaps.length - 1].status = 'approved'; }
            notify(d, [to], 'swap', { ...shiftVars(d, swap), status: 'pending' }, 'swap');
          }, { category: 'Schedule' });
          toast('Swap request sent for approval'); setSwap(null);
        }}>Send request</button>}>
          <p>{fmtLong(swap.date, me.language)} · {swap.start}–{swap.end}</p>
          <Field label="Swap with"><select value={to} onChange={(e) => setTo(e.target.value)}><option value="">Choose a qualified colleague…</option>{colleagues.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          {to && <ViolationList v={v} compact />}
        </Modal>
      )}
    </>
  );
}

function PickUp() {
  const { s, cfg, me, t, act, toast } = useStore();
  const list = useMemo(() => s.shifts
    .filter((x) => !x.employeeId && x.date >= today() && me.assignments.some((a) => a.positionId === x.positionId))
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)), [s, me]);
  return (
    <>
      <h3>{t('available')}</h3>
      {list.length === 0 && <p className="muted">No open shifts match your job assignments right now.</p>}
      {list.map((x) => {
        const v = evaluate(s, cfg, x, me.id);
        const bid = x.bids.some((b) => b.employeeId === me.id);
        return (
          <div key={x.id} className="m-card">
            <div className="row between"><b>{fmtShort(x.date, me.language)} · {x.start}–{x.end}</b>{x.offeredTo?.includes(me.id) && <Badge tone="blue">Offered to you</Badge>}</div>
            <div>{posById(s, x.positionId).name} · {deptOfShift(s, x).name}</div>
            <div className="muted small">{x.openReason} · {x.bids.length} bids</div>
            {v.length > 0 && <ViolationList v={v} compact />}
            <button className={`btn small ${bid ? 'ghost' : 'primary'}`} disabled={!bid && hasBlock(v)} onClick={() => {
              act(bid ? 'Bid withdrawn' : 'Bid placed', (d) => {
                const sh = d.shifts.find((y) => y.id === x.id)!;
                sh.bids = bid ? sh.bids.filter((b) => b.employeeId !== me.id) : [...sh.bids, { employeeId: me.id, at: nowISO() }];
              }, { category: 'Open shifts', detail: `${me.name} · ${x.date} ${x.start} ${posById(s, x.positionId).name}` });
              toast(bid ? 'Bid withdrawn' : 'Bid placed. You will be notified if you are awarded the shift.');
            }}>{bid ? t('withdraw') : t('bid')}</button>
          </div>
        );
      })}
    </>
  );
}

function Clock() {
  const { s, me, t, act, toast } = useStore();
  const [distance, setDistance] = useState(35);
  const [offline, setOffline] = useState(false);
  const [fit, setFit] = useState(true);
  const open = s.punches.find((p) => p.employeeId === me.id && !p.out);
  const ems = me.assignments.some((a) => posById(s, a.positionId).departmentId === 'd-ems');
  const ws = weekStartOf(today());
  const punches = s.punches.filter((p) => p.employeeId === me.id && toLocalDate(p.in) >= ws).sort((a, b) => b.in.localeCompare(a.in));
  const worked = punches.reduce((a, p) => a + punchHours(p), 0);
  return (
    <>
      <div className="m-card hero center">
        <div className="clock-face">{fmtTime(new Date())}</div>
        <div className="muted small">{open ? `${t('clockedInSince')} ${fmtTime(open.in)}` : 'Mobile GPS · geofenced'}</div>
        <Field label={`GPS distance from site: ${distance} m`}><input type="range" min={0} max={500} value={distance} onChange={(e) => setDistance(Number(e.target.value))} /></Field>
        <Toggle checked={offline} onChange={setOffline} label="Offline mode (sync when back online)" />
        {ems && !open && <Toggle checked={fit} onChange={setFit} label={t('declareFit')} />}
        <button className={`btn big ${open ? 'danger' : 'primary'}`} onClick={() => {
          act('Mobile punch', (d) => { doPunch(d, d.employees.find((e) => e.id === me.id)!, 'Mobile GPS', { distanceM: distance, offline, fit: ems && !open ? fit : undefined, location: `${distance} m from site` }); }, { silent: true });
          toast(open ? 'Clocked out' : distance > 150 ? 'Clocked in, but flagged: outside geofence' : 'Clocked in');
        }}>{open ? t('clockOut') : t('clockIn')}</button>
      </div>
      <h4>Timesheet · week of {fmtShort(ws, me.language)} · {round1(worked)} h</h4>
      {punches.map((p) => <div key={p.id} className="m-card small">{fmtShort(toLocalDate(p.in), me.language)} · {fmtTime(p.in)} → {p.out ? fmtTime(p.out) : '…'} · {round1(punchHours(p))} h {p.flags.map((f) => <Badge key={f} tone="amber">{f}</Badge>)}</div>)}
    </>
  );
}

function MyLeave() {
  const { s, me, t } = useStore();
  const [form, setForm] = useState(false);
  const mine = s.leaves.filter((l) => l.employeeId === me.id).sort((a, b) => b.start.localeCompare(a.start));
  return (
    <>
      <h3>{t('balances')}</h3>
      <div className="m-row wrap">{LEAVE_TYPES.map((x) => <div key={x} className="m-tile"><b>{round1(me.balances[x])} h</b><span>{x}</span></div>)}</div>
      <button className="btn primary" onClick={() => setForm(true)}>{t('requestLeave')}</button>
      {mine.map((l) => {
        const ap = s.approvals.find((a) => a.id === l.approvalId);
        return (
          <div key={l.id} className="m-card">
            <div className="row between"><b>{l.type}</b><Badge tone={l.status === 'approved' ? 'green' : l.status === 'denied' ? 'red' : 'amber'}>{l.status}</Badge></div>
            <div className="small">{fmtShort(l.start, me.language)} → {fmtShort(l.end, me.language)} · {l.reason}</div>
            {ap && <div className="steps">{ap.steps.map((st, i) => <span key={i} className={`step ${st.status}`}>{st.label}</span>)}</div>}
          </div>
        );
      })}
      {form && <LeaveForm forEmpId={me.id} onClose={() => setForm(false)} />}
    </>
  );
}

function MyProfile() {
  const { me, act, toast, t } = useStore();
  const upd = (label: string, fn: (e: typeof me) => void) => act(label, (d) => fn(d.employees.find((x) => x.id === me.id)!), { category: 'People', detail: me.name });
  return (
    <>
      <div className="m-card"><b>{me.name}</b><div className="muted small">{me.email} · {me.phone} · Badge {me.badge}</div></div>
      <Field label="Language / Idioma"><select value={me.language} onChange={(e) => upd('Language changed', (x) => { x.language = e.target.value as 'en'; })}><option value="en">English</option><option value="es">Español</option></select></Field>
      <h4>Notifications</h4>
      <Toggle checked={me.notify.push} onChange={(v) => upd('Notification prefs', (x) => { x.notify.push = v; })} label="Push" />
      <Toggle checked={me.notify.sms} onChange={(v) => upd('Notification prefs', (x) => { x.notify.sms = v; })} label="SMS (call-outs)" />
      <Toggle checked={me.notify.email} onChange={(v) => upd('Notification prefs', (x) => { x.notify.email = v; })} label="Email" />
      <h4>Availability</h4>
      <Toggle checked={me.preferences.prefersNights} onChange={(v) => upd('Preference', (x) => { x.preferences.prefersNights = v; })} label="I prefer night shifts" />
      <div className="chips">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => <label key={d} className="chip-check"><input type="checkbox" checked={me.preferences.unavailableDays.includes(i)} onChange={(e) => upd('Availability', (x) => { x.preferences.unavailableDays = e.target.checked ? [...x.preferences.unavailableDays, i] : x.preferences.unavailableDays.filter((y) => y !== i); })} />Unavailable {d}</label>)}</div>
      <h4>Credentials</h4>
      {me.credentials.map((c, i) => {
        const days = diffDays(today(), c.expires);
        return (
          <div key={c.name} className={`m-card ${days < 0 ? 'bad' : days <= 30 ? 'warn' : ''}`}>
            <b>{c.name}</b> · exp {c.expires} {days < 0 ? <Badge tone="red">expired</Badge> : days <= 30 ? <Badge tone="amber">{days} d</Badge> : <Badge tone="green">current</Badge>}
            <label className="link small upload">Upload renewal<input type="file" hidden onChange={() => { upd('Credential renewal uploaded', (x) => { x.credentials[i].expires = addDays(today(), 730); }); act('Renewal verified', (d) => audit(d, me.id, 'Credential verified', 'Compliance', `${me.name} ${c.name}`), { silent: true }); toast(`${c.name} renewal uploaded and verified`); }} /></label>
          </div>
        );
      })}
      <h4>{t('fitness')}</h4>
      <div className="row gap">
        <button className="btn small primary" onClick={() => { upd('Fitness declaration', (x) => { x.fitness.push({ date: today(), fit: true, note: 'Self-declared in app' }); }); toast('Declaration recorded'); }}>{t('declareFit')}</button>
        <button className="btn small ghost" onClick={() => { upd('Fitness declaration (unfit)', (x) => { x.fitness.push({ date: today(), fit: false, note: 'Self-declared in app' }); }); toast('Recorded. You will not be offered shifts until you declare fit again.', 'warn'); }}>Not fit today</button>
      </div>
      <p className="muted small">Last: {me.fitness.length ? `${me.fitness[me.fitness.length - 1].date} (${me.fitness[me.fitness.length - 1].fit ? 'fit' : 'not fit'})` : 'none'}</p>
    </>
  );
}
