import { useEffect, useRef, useState, type ReactElement } from 'react';
import { useStore } from './store';
import { ROLE_LABEL, type Permission } from './types';
import { Avatar } from './components/ui';
import Dashboard from './pages/Dashboard';
import Schedule from './pages/Schedule';
import OpenShifts from './pages/OpenShifts';
import Forecast from './pages/Forecast';
import TimeAttendance from './pages/TimeAttendance';
import Leave from './pages/Leave';
import Approvals from './pages/Approvals';
import People from './pages/People';
import LaborCost from './pages/LaborCost';
import Payroll from './pages/Payroll';
import Analytics from './pages/Analytics';
import Notifications from './pages/Notifications';
import RulesConfig from './pages/RulesConfig';
import Admin from './pages/Admin';
import EmployeePortal from './pages/EmployeePortal';

interface NavItem { id: string; perm?: Permission; any?: Permission[]; el: () => ReactElement; }

// Order matters: the first PRIMARY_COUNT visible items are pills, the rest go under "More".
const NAV: NavItem[] = [
  { id: 'dashboard', el: () => <Dashboard /> },
  { id: 'schedule', any: ['schedule.edit', 'analytics.view'], el: () => <Schedule /> },
  { id: 'openShifts', any: ['openshift.award'], el: () => <OpenShifts /> },
  { id: 'time', perm: 'time.approve', el: () => <TimeAttendance /> },
  { id: 'leave', any: ['leave.approve', 'payroll.export'], el: () => <Leave /> },
  { id: 'approvals', any: ['leave.approve', 'time.approve', 'rules.configure'], el: () => <Approvals /> },
  { id: 'people', any: ['people.edit', 'schedule.edit', 'admin'], el: () => <People /> },
  { id: 'payroll', any: ['payroll.export', 'time.approve'], el: () => <Payroll /> },
  { id: 'forecast', any: ['forecast.approve'], el: () => <Forecast /> },
  { id: 'laborCost', any: ['analytics.view'], el: () => <LaborCost /> },
  { id: 'analytics', perm: 'analytics.view', el: () => <Analytics /> },
  { id: 'notifications', el: () => <Notifications /> },
  { id: 'rules', any: ['rules.configure', 'schedule.edit', 'admin'], el: () => <RulesConfig /> },
  { id: 'admin', perm: 'admin', el: () => <Admin /> },
];
const PRIMARY_COUNT = 5;

const useHash = () => {
  const [h, setH] = useState(() => window.location.hash.replace('#/', '') || 'dashboard');
  useEffect(() => {
    const f = () => setH(window.location.hash.replace('#/', '') || 'dashboard');
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  return [h, (v: string) => { window.location.hash = `#/${v}`; }] as const;
};

export const Logo = () => (
  <span className="logo" aria-hidden="true">
    <svg viewBox="0 0 24 24" width="16" height="16"><path d="M6 15.5c0 2 2 3 6 3s6-1.4 6-3.6-2.2-3-6-3.4-5.4-1.3-5.4-3.2S8.4 5.5 12 5.5s5.2 1 5.6 2.6" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" /></svg>
  </span>
);

export default function App() {
  const { s, me, can, act, t, reset, toasts } = useStore();
  const [route, go] = useHash();
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const isEmployee = me.role === 'employee';
  const visible = NAV.filter((n) => (!n.perm || can(n.perm)) && (!n.any || n.any.some((p) => can(p))));
  const current = visible.find((n) => n.id === route.split(/[/?]/)[0]) ?? visible[0];
  const primary = visible.slice(0, PRIMARY_COUNT);
  const more = visible.slice(PRIMARY_COUNT);
  const currentInMore = more.some((m) => m.id === current?.id);
  const pendingForMe = s.approvals.filter((a) => a.status === 'pending' && a.steps.some((st) => st.status === 'pending' && (me.role === 'sysAdmin' || st.role === me.role))).length;
  const unread = s.notifications.filter((n) => n.to === me.id && !n.read).length;

  useEffect(() => {
    const h = (e: MouseEvent) => { if (moreRef.current && !moreRef.current.contains(e.target as Node)) setMoreOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  const personas = s.employees.filter((e) => e.status !== 'Terminated');
  const badge = (id: string) => (id === 'approvals' && pendingForMe > 0 ? pendingForMe : id === 'notifications' && unread > 0 ? unread : 0);

  return (
    <div className={`app ${isEmployee ? 'employee-mode' : ''}`}>
      <div className="frame">
        {s.environment === 'sandbox' && (
          <div className="sandbox-banner">
            <span>Sandbox: rules and pay changes are evaluated against the sandbox configuration and are not live.</span>
            <button className="btn tiny" onClick={() => act('Switched to production', (d) => { d.environment = 'production'; }, { category: 'Config' })}>Exit sandbox</button>
          </div>
        )}
        <header className="topbar">
          <div className="brand">
            <Logo />
            <span className="wordmark">shiftora</span>
          </div>
          {!isEmployee && (
            <div className="navwrap">
            <nav className="pillnav" aria-label="Main">
              {primary.map((n) => (
                <a key={n.id} href={`#/${n.id}`} className={current?.id === n.id ? 'active' : ''}>
                  {t(n.id)}{badge(n.id) > 0 && <span className="count">{badge(n.id)}</span>}
                </a>
              ))}
            </nav>
              {more.length > 0 && (
                <div className="more" ref={moreRef}>
                  <button className={`more-btn ${currentInMore ? 'active' : ''}`} onClick={() => setMoreOpen(!moreOpen)} aria-expanded={moreOpen}>
                    {currentInMore ? t(current!.id) : 'More'} <span className="chev">▾</span>
                  </button>
                  {moreOpen && (
                    <div className="more-menu" role="menu">
                      {more.map((n) => (
                        <a key={n.id} href={`#/${n.id}`} role="menuitem" className={current?.id === n.id ? 'active' : ''} onClick={() => setMoreOpen(false)}>
                          {t(n.id)}{badge(n.id) > 0 && <span className="count">{badge(n.id)}</span>}
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          <span className="spacer" />
          <div className="top-tools">
            {!isEmployee && (
              <select className="entity-select pill-select" value={s.activeEntityId} onChange={(e) => act('Switched entity', (d) => { d.activeEntityId = e.target.value; }, { silent: true })} aria-label="Entity">
                <option value="">All entities</option>
                {s.entities.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            )}
            <button className="round-btn bell" onClick={() => go(isEmployee ? 'home' : 'notifications')} title="Notifications" aria-label="Notifications">
              <svg viewBox="0 0 24 24" width="17" height="17"><path d="M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9Zm4 10a2 2 0 0 0 4 0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
              {unread > 0 && <span className="dot">{unread}</span>}
            </button>
            <div className="persona">
              <Avatar name={me.name} size={30} />
              <select value={me.id} onChange={(e) => { act('Signed in as another persona', (d) => { d.currentUserId = e.target.value; }, { silent: true }); go(''); }} aria-label="Switch persona">
                <optgroup label="Managers & admins">
                  {personas.filter((p) => p.role !== 'employee').map((p) => <option key={p.id} value={p.id}>{p.name} — {p.title ?? ROLE_LABEL[p.role]}</option>)}
                </optgroup>
                <optgroup label="Employees (self-service / mobile)">
                  {personas.filter((p) => p.role === 'employee').map((p) => <option key={p.id} value={p.id}>{p.name} — {p.type}</option>)}
                </optgroup>
              </select>
            </div>
          </div>
        </header>

        {isEmployee ? <EmployeePortal key={me.id} /> :<main className="main">{current ? current.el() : null}</main>}

        {!isEmployee && (
          <footer className="foot">
            <span className="muted small">Signed in as <b>{me.name}</b> · {ROLE_LABEL[me.role]}{me.scopeDeptIds.length ? ` · scope: ${me.scopeDeptIds.length} department${me.scopeDeptIds.length > 1 ? 's' : ''}` : ''}</span>
            <span className="spacer" />
            <button className="btn tiny ghost" onClick={() => { if (confirm('Reset all demo data to the seeded state?')) reset(); }}>Reset demo data</button>
          </footer>
        )}
      </div>

      <div className="toasts" aria-live="polite">
        {toasts.map((x) => <div key={x.id} className={`toast ${x.kind}`}>{x.text}</div>)}
      </div>
    </div>
  );
}
