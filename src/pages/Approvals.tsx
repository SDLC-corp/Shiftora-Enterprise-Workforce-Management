import { useState } from 'react';
import { useStore } from '../store';
import { Badge, Card, PageHead, Tabs } from '../components/ui';
import { empById, deptById } from '../lib/engine';
import { fmtDateTime } from '../lib/dates';
import { canActOnStep, decideApproval } from '../lib/actions';
import { ROLE_LABEL } from '../types';

export default function Approvals() {
  const { s, cfg, act, me, toast, inScope } = useStore();
  const [tab, setTab] = useState<'mine' | 'all' | 'done'>('mine');
  const [comment, setComment] = useState<Record<string, string>>({});
  const scoped = s.approvals.filter((a) => !a.departmentId || inScope(a.departmentId));
  const list = scoped.filter((a) => {
    const step = a.steps.find((x) => x.status === 'pending');
    if (tab === 'mine') return a.status === 'pending' && step && canActOnStep(me, step.role, a.departmentId);
    if (tab === 'all') return a.status === 'pending';
    return a.status !== 'pending';
  });
  const kindTone = { leave: 'blue', swap: 'teal', overtime: 'amber', override: 'red', forecast: 'purple' } as const;

  return (
    <div>
      <PageHead title="Approvals" sub="Multi-step workflows configured in Rules & config. Each step is routed to the right role and department scope." />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'mine', label: 'Waiting on me' }, { id: 'all', label: 'All pending' }, { id: 'done', label: 'Completed' }]} />
      <div className="cards-list">
        {list.map((a) => {
          const step = a.steps.find((x) => x.status === 'pending');
          const mine = step && canActOnStep(me, step.role, a.departmentId);
          return (
            <Card key={a.id}>
              <div className="row between">
                <div><Badge tone={kindTone[a.kind]}>{a.kind}</Badge> <b>{a.summary}</b><div className="muted small">Requested by {empById(s, a.requestedBy)?.name} · {fmtDateTime(a.createdAt)}{a.departmentId && ` · ${deptById(s, a.departmentId).name}`}</div></div>
                <Badge tone={a.status === 'approved' ? 'green' : a.status === 'denied' ? 'red' : 'amber'}>{a.status}</Badge>
              </div>
              <div className="steps">
                {a.steps.map((st, i) => (
                  <span key={i} className={`step ${st.status}`} title={st.comment}>
                    {i + 1}. {st.label} <span className="muted">({ROLE_LABEL[st.role]})</span>{st.by && ` · ${empById(s, st.by)?.name}`}
                  </span>
                ))}
              </div>
              {mine && (
                <div className="row gap">
                  <input placeholder="Comment (optional)" value={comment[a.id] ?? ''} onChange={(e) => setComment({ ...comment, [a.id]: e.target.value })} className="grow" />
                  <button className="btn primary small" onClick={() => { act('Approval decision', (d) => decideApproval(d, cfg, a.id, d.employees.find((e) => e.id === me.id)!, 'approved', comment[a.id]), { silent: true }); toast('Approved'); }}>Approve</button>
                  <button className="btn ghost small" onClick={() => { act('Approval decision', (d) => decideApproval(d, cfg, a.id, d.employees.find((e) => e.id === me.id)!, 'denied', comment[a.id]), { silent: true }); toast('Denied', 'warn'); }}>Deny</button>
                </div>
              )}
              {!mine && a.status === 'pending' && <p className="muted small">Waiting on {step ? ROLE_LABEL[step.role] : '—'}</p>}
            </Card>
          );
        })}
        {list.length === 0 && <p className="muted">Nothing here.</p>}
      </div>
    </div>
  );
}
