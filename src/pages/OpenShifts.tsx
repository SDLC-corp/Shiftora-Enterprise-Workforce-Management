import { Fragment, useMemo, useState } from 'react';
import { useStore } from '../store';
import { useDepts } from '../lib/hooks';
import { Badge, Card, Empty, PageHead, ViolationList, Avatar, Toggle } from '../components/ui';
import { coverage, deptOfShift, eligiblePool, empById, hasBlock, posById } from '../lib/engine';
import { addDays, fmtDateTime, fmtShort, nowISO, relTime, round1, today, uid } from '../lib/dates';
import { awardShift, offerShift } from '../lib/actions';
import type { Shift } from '../types';

export default function OpenShifts() {
  const { s, cfg, act, can, me, toast } = useStore();
  const depts = useDepts();
  const ids = new Set(depts.map((d) => d.id));
  const [deptF, setDeptF] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const [topN, setTopN] = useState(5);
  const [channels, setChannels] = useState({ push: true, sms: true, email: true });
  const T = today();

  const open = useMemo(
    () => s.shifts
      .filter((x) => !x.employeeId && x.date >= T && ids.has(posById(s, x.positionId).departmentId) && (!deptF || posById(s, x.positionId).departmentId === deptF))
      .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [s, deptF, depts.length],
  );
  const shift = open.find((x) => x.id === sel) ?? open[0];
  const pool = useMemo(() => (shift ? eligiblePool(s, cfg, shift) : []), [s, cfg, shift]);
  const log = s.audit.filter((a) => a.category === 'Open shifts').slice(0, 12);

  const reasons = open.reduce<Record<string, number>>((acc, x) => {
    const k = (x.openReason ?? 'Vacancy').split(/[–(]/)[0].replace(/\d{1,2}:\d{2}/, '').trim() || 'Vacancy';
    acc[k] = (acc[k] ?? 0) + 1;
    return acc;
  }, {});

  const scan = () => {
    let created = 0;
    act('Vacancy scan', (d) => {
      for (const dept of depts) {
        for (let i = 0; i < 7; i++) {
          const date = addDays(T, i);
          const c = coverage(d, dept.id, date);
          const pos = d.positions.find((p) => p.departmentId === dept.id)!;
          const tpl = dept.kind === 'Fire/EMS' ? ['07:00', '07:00'] : dept.kind === 'Parks' ? ['10:00', '18:00'] : ['07:00', '19:00'];
          const needDay = Math.max(0, c.minDay - c.day - c.openDay);
          for (let k = 0; k < needDay; k++) { d.shifts.push({ id: uid('sh'), date, start: tpl[0], end: tpl[1], positionId: pos.id, employeeId: null, status: 'open', bids: [], premiums: [], openReason: 'Below minimum staffing (auto-detected)' }); created++; }
          const needNight = dept.kind === 'Fire/EMS' ? 0 : Math.max(0, c.minNight - c.night - c.openNight);
          for (let k = 0; k < needNight; k++) { d.shifts.push({ id: uid('sh'), date, start: '19:00', end: '07:00', positionId: pos.id, employeeId: null, status: 'open', bids: [], premiums: [], openReason: 'Below minimum staffing (auto-detected)' }); created++; }
        }
      }
    }, { category: 'Open shifts' });
    toast(created ? `${created} vacancies detected and posted` : 'No new vacancies: coverage meets minimums', created ? 'warn' : 'ok');
  };

  return (
    <div>
      <PageHead
        title="Open shifts & bidding"
        sub="Vacancies from sick calls, leave and demand spikes are filled from the eligible pool in union-agreement order. Every offer, bid and award is logged."
        actions={<>
          <select value={deptF} onChange={(e) => setDeptF(e.target.value)}><option value="">All departments</option>{depts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          {can('schedule.edit') && <button className="btn" onClick={scan}>⌕ Scan for vacancies</button>}
        </>}
      />
      <div className="chips" style={{ marginBottom: 12 }}>
        {Object.entries(reasons).map(([k, v]) => <Badge key={k} tone="amber">{k}: {v}</Badge>)}
      </div>
      {open.length === 0 ? <Empty>🎉 No open shifts. Every shift is covered.</Empty> : (
        <div className="split">
          <div className="list-col">
            {open.map((x) => (
              <button key={x.id} className={`list-item ${shift?.id === x.id ? 'sel' : ''}`} onClick={() => setSel(x.id)}>
                <div className="row between"><b>{fmtShort(x.date)} · {x.start}–{x.end}</b>{x.status === 'offered' ? <Badge tone="blue">Offered</Badge> : <Badge tone="amber">Open</Badge>}</div>
                <div>{posById(s, x.positionId).name} · {deptOfShift(s, x).name}</div>
                <div className="muted small">{x.openReason ?? 'Vacancy'}{x.bids.length ? ` · ${x.bids.length} bid${x.bids.length > 1 ? 's' : ''}` : ''}</div>
              </button>
            ))}
          </div>
          {shift && (
            <div className="detail-col">
              <OpenShiftConsole
                shift={shift}
                pool={pool}
                topN={topN}
                setTopN={setTopN}
                channels={channels}
                setChannels={setChannels}
                onOffer={() => {
                  const list = pool.filter((c) => !hasBlock(c.violations)).slice(0, topN).map((c) => c.emp.id);
                  act('Offer sent', (d) => {
                    const before = d.notifications.length;
                    offerShift(d, shift.id, list, me.id);
                    const added = d.notifications.length - before;
                    for (const n of d.notifications.slice(0, added)) {
                      n.channels = n.channels.filter((c) => c === 'in-app' || (c in channels ? channels[c as keyof typeof channels] : true));
                    }
                  }, { silent: true });
                  toast(`Offered to ${list.length} staff via ${Object.entries(channels).filter(([, v]) => v).map(([k]) => k).join(', ')}`);
                }}
                onSimulate={() => {
                  const offered = shift.offeredTo ?? pool.filter((c) => !hasBlock(c.violations)).slice(0, topN).map((c) => c.emp.id);
                  const responders = offered.filter((id, i) => !shift.bids.some((b) => b.employeeId === id) && (i % 2 === 0));
                  act('Bids received', (d) => {
                    const x = d.shifts.find((y) => y.id === shift.id)!;
                    for (const id of responders) x.bids.push({ employeeId: id, at: nowISO() });
                  }, { category: 'Open shifts', detail: `${responders.length} replies (SMS "YES" / app)` });
                  toast(`${responders.length} employees replied`);
                }}
                onAward={(empId) => {
                  act('Award', (d) => awardShift(d, shift.id, empId, me.id, shift.bids.some((b) => b.employeeId === empId) ? 'bid' : 'direct assignment'), { silent: true });
                  toast(`Awarded to ${empById(s, empId)?.name}; confirmation sent with calendar invite`);
                  setSel(null);
                }}
                canAward={can('openshift.award')}
              />
            </div>
          )}
        </div>
      )}
      <Card title="Offer, bid & award log (audit)">
        <table className="tbl">
          <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Detail</th></tr></thead>
          <tbody>{log.map((a) => <tr key={a.id}><td>{fmtDateTime(a.at)}</td><td>{empById(s, a.actorId)?.name}</td><td>{a.action}</td><td className="small">{a.detail}</td></tr>)}</tbody>
        </table>
      </Card>
    </div>
  );
}

function OpenShiftConsole({ shift, pool, topN, setTopN, channels, setChannels, onOffer, onSimulate, onAward, canAward }: {
  shift: Shift; pool: ReturnType<typeof eligiblePool>; topN: number; setTopN: (n: number) => void;
  channels: { push: boolean; sms: boolean; email: boolean }; setChannels: (c: { push: boolean; sms: boolean; email: boolean }) => void;
  onOffer: () => void; onSimulate: () => void; onAward: (id: string) => void; canAward: boolean;
}) {
  const { s } = useStore();
  const [expanded, setExpanded] = useState<string | null>(null);
  const dept = deptOfShift(s, shift);
  const bidders = new Set(shift.bids.map((b) => b.employeeId));
  const eligible = pool.filter((c) => !hasBlock(c.violations));
  return (
    <Card title={<>Open shift fill console</>} actions={<Badge tone="teal">Ordering: {dept.orderingMode}</Badge>}>
      <div className="fill-head">
        <div><div className="big">{posById(s, shift.positionId).name}</div><div className="muted">{dept.name} · {fmtShort(shift.date)} {shift.start}–{shift.end}</div></div>
        <div className="stats">
          <div><b>{pool.length}</b><span>qualified</span></div>
          <div><b>{eligible.length}</b><span>eligible</span></div>
          <div><b>{shift.offeredTo?.length ?? 0}</b><span>offered</span></div>
          <div><b>{shift.bids.length}</b><span>bids</span></div>
        </div>
      </div>
      <p className="muted small">Reason: {shift.openReason ?? 'Vacancy'}{shift.offeredAt && ` · offered ${relTime(shift.offeredAt)}`} · union: {posById(s, shift.positionId).union ?? 'n/a'}</p>
      {canAward && (
        <div className="offer-bar">
          <label>Call-out list: top <input type="number" min={1} max={20} value={topN} onChange={(e) => setTopN(Number(e.target.value))} style={{ width: 56 }} /></label>
          <Toggle checked={channels.push} onChange={(v) => setChannels({ ...channels, push: v })} label="Push" />
          <Toggle checked={channels.sms} onChange={(v) => setChannels({ ...channels, sms: v })} label="SMS" />
          <Toggle checked={channels.email} onChange={(v) => setChannels({ ...channels, email: v })} label="Email" />
          <span className="spacer" />
          <button className="btn" onClick={onOffer} disabled={!eligible.length}>Send offer</button>
          <button className="btn ghost" onClick={onSimulate} title="Simulate staff replying YES by SMS or the app">Simulate replies</button>
        </div>
      )}
      <table className="tbl pool">
        <thead><tr><th>#</th><th>Employee</th><th>Order basis</th><th>Week hrs</th><th>Rules</th><th /></tr></thead>
        <tbody>
          {pool.map((c) => (
            <Fragment key={c.emp.id}>
              <tr className={`${hasBlock(c.violations) ? 'blocked' : ''} ${bidders.has(c.emp.id) ? 'bidder' : ''}`}>
                <td>{c.rank}</td>
                <td><div className="row gap-s"><Avatar name={c.emp.name} size={22} /><span>{c.emp.name}{bidders.has(c.emp.id) && <Badge tone="blue">BID</Badge>}<div className="muted small">{c.emp.type}</div></span></div></td>
                <td className="small">{c.reason}</td>
                <td>{round1(c.weekHours)}</td>
                <td>
                  <button className="link" onClick={() => setExpanded(expanded === c.emp.id ? null : c.emp.id)}>
                    {hasBlock(c.violations) ? <Badge tone="red">Blocked</Badge> : c.violations.length ? <Badge tone="amber">{c.violations.length} warning</Badge> : <Badge tone="green">Clear</Badge>}
                  </button>
                </td>
                <td>{canAward && <button className="btn tiny primary" disabled={hasBlock(c.violations)} onClick={() => onAward(c.emp.id)}>Award</button>}</td>
              </tr>
              {expanded === c.emp.id && <tr><td /><td colSpan={5}><ViolationList v={c.violations} compact /></td></tr>}
            </Fragment>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
