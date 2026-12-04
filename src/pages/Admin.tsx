import { useState } from 'react';
import { useStore } from '../store';
import { Badge, Card, Field, Modal, PageHead, Tabs, Toggle, download, toCSV } from '../components/ui';
import { deptById, empById, posById, primaryAssignment } from '../lib/engine';
import { fmtDateTime, nowISO, today, uid } from '../lib/dates';
import { ALL_PERMISSIONS, ROLE_LABEL, WORKER_TYPES, type Department, type Integration, type RoleKey, type WorkerType } from '../types';

type TabId = 'org' | 'roles' | 'delegation' | 'security' | 'integrations' | 'api' | 'bulk' | 'locale' | 'audit';

export default function Admin() {
  const [tab, setTab] = useState<TabId>('org');
  return (
    <div>
      <PageHead title="Administration" sub="Multi-tenant and multi-entity setup, role-based access, delegated admins, security, integrations, bulk data, localization and audit logs." />
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'org', label: 'Tenants & org' }, { id: 'roles', label: 'Roles & permissions' }, { id: 'delegation', label: 'Delegated admins' },
        { id: 'security', label: 'Security & SSO' }, { id: 'integrations', label: 'Integrations' }, { id: 'api', label: 'API & webhooks' },
        { id: 'bulk', label: 'Bulk import / export' }, { id: 'locale', label: 'Localization' }, { id: 'audit', label: 'Audit log' },
      ]} />
      {tab === 'org' && <OrgAdmin />}
      {tab === 'roles' && <RolesAdmin />}
      {tab === 'delegation' && <Delegation />}
      {tab === 'security' && <SecurityAdmin />}
      {tab === 'integrations' && <Integrations />}
      {tab === 'api' && <ApiAdmin />}
      {tab === 'bulk' && <Bulk />}
      {tab === 'locale' && <LocaleAdmin />}
      {tab === 'audit' && <AuditLog />}
    </div>
  );
}

function OrgAdmin() {
  const { s, act, toast } = useStore();
  const [editing, setEditing] = useState<Department | null>(null);
  const [tenant, setTenant] = useState('');
  const [entity, setEntity] = useState('');
  return (
    <>
      <div className="grid2">
        <Card title="Tenants">
          <table className="tbl"><thead><tr><th>Tenant</th><th>Plan</th><th>Region</th><th /></tr></thead>
            <tbody>{s.tenants.map((t) => <tr key={t.id}><td>{t.name}</td><td>{t.plan}</td><td>{t.region}</td><td>{t.id === s.tenant.id ? <Badge tone="green">current</Badge> : <Badge>isolated</Badge>}</td></tr>)}</tbody>
          </table>
          <p className="muted small">Each tenant's data is logically isolated and encrypted with its own key. Switching tenants needs SSO re-authentication.</p>
          <div className="row gap"><input placeholder="New tenant name" value={tenant} onChange={(e) => setTenant(e.target.value)} /><button className="btn small" disabled={!tenant} onClick={() => { act('Tenant provisioned', (d) => { d.tenants.push({ id: uid('t'), name: tenant, plan: 'Enterprise', region: 'US-Central' }); }, { category: 'Admin', detail: tenant }); setTenant(''); toast('Tenant provisioned (empty, isolated)'); }}>Provision</button></div>
        </Card>
        <Card title="Entities (multi-entity)">
          <ul className="plain">{s.entities.map((e) => <li key={e.id}><b>{e.name}</b> <span className="muted">· {e.kind} · {s.departments.filter((d) => d.entityId === e.id).length} departments</span></li>)}</ul>
          <div className="row gap"><input placeholder="New entity (e.g. Riverbend State University)" value={entity} onChange={(e) => setEntity(e.target.value)} className="grow" /><button className="btn small" disabled={!entity} onClick={() => { act('Entity added', (d) => { d.entities.push({ id: uid('en'), name: entity, kind: 'Education' }); }, { category: 'Admin', detail: entity }); setEntity(''); }}>Add</button></div>
        </Card>
      </div>
      <Card title="Departments" actions={<button className="btn small" onClick={() => setEditing({ id: uid('d'), entityId: s.entities[0].id, division: 'New division', name: 'New department', kind: 'Dining', costCenter: 'CC-0000', glAccount: '0000', minStaff: { day: 1, night: 0 }, demandDriver: 'Transactions', demandBase: 100, unitsPerStaff: 50, budgetWeekly: 5000, orderingMode: 'seniority', geofence: { label: 'Site', lat: 0, lng: 0, radiusM: 150 }, ipAllow: '10.0.0.0/8', events: [] })}>+ Department</button>}>
        <table className="tbl">
          <thead><tr><th>Department</th><th>Entity / division</th><th>Cost center / GL</th><th>Min staff</th><th>Budget / wk</th><th>Bid ordering</th><th>Geofence</th><th>IP allow-list</th><th /></tr></thead>
          <tbody>{s.departments.map((d) => (
            <tr key={d.id}><td><b>{d.name}</b><div className="muted small">{d.kind}</div></td><td className="small">{s.entities.find((e) => e.id === d.entityId)?.name}<br />{d.division}</td><td className="small">{d.costCenter}<br />{d.glAccount}</td><td>☀{d.minStaff.day} ☾{d.minStaff.night}</td><td>${d.budgetWeekly.toLocaleString()}</td><td>{d.orderingMode}</td><td className="small">{d.geofence.label}<br />{d.geofence.radiusM} m</td><td className="small">{d.ipAllow}</td><td><button className="btn tiny ghost" onClick={() => setEditing(structuredClone(d))}>Edit</button></td></tr>
          ))}</tbody>
        </table>
      </Card>
      {editing && (
        <Modal wide title={editing.name} onClose={() => setEditing(null)} footer={<><button className="btn ghost" onClick={() => setEditing(null)}>Cancel</button><button className="btn primary" onClick={() => {
          act('Department saved', (d) => {
            const i = d.departments.findIndex((x) => x.id === editing.id);
            if (i >= 0) d.departments[i] = editing;
            else { d.departments.push(editing); d.positions.push({ id: uid('p'), departmentId: editing.id, name: 'Staff', requiredCreds: [] }); }
          }, { category: 'Admin', detail: editing.name });
          setEditing(null);
        }}>Save</button></>}>
          <div className="form-grid four">
            <Field label="Name"><input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></Field>
            <Field label="Entity"><select value={editing.entityId} onChange={(e) => setEditing({ ...editing, entityId: e.target.value })}>{s.entities.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
            <Field label="Division"><input value={editing.division} onChange={(e) => setEditing({ ...editing, division: e.target.value })} /></Field>
            <Field label="Kind"><select value={editing.kind} onChange={(e) => setEditing({ ...editing, kind: e.target.value as Department['kind'] })}>{['Hospital', 'Fire/EMS', 'Parks', 'Dining'].map((k) => <option key={k}>{k}</option>)}</select></Field>
            <Field label="Cost center"><input value={editing.costCenter} onChange={(e) => setEditing({ ...editing, costCenter: e.target.value })} /></Field>
            <Field label="GL account"><input value={editing.glAccount} onChange={(e) => setEditing({ ...editing, glAccount: e.target.value })} /></Field>
            <Field label="Min staff (day)"><input type="number" value={editing.minStaff.day} onChange={(e) => setEditing({ ...editing, minStaff: { ...editing.minStaff, day: Number(e.target.value) } })} /></Field>
            <Field label="Min staff (night)"><input type="number" value={editing.minStaff.night} onChange={(e) => setEditing({ ...editing, minStaff: { ...editing.minStaff, night: Number(e.target.value) } })} /></Field>
            <Field label="Weekly budget ($)"><input type="number" value={editing.budgetWeekly} onChange={(e) => setEditing({ ...editing, budgetWeekly: Number(e.target.value) })} /></Field>
            <Field label="Bid ordering (per CBA)"><select value={editing.orderingMode} onChange={(e) => setEditing({ ...editing, orderingMode: e.target.value as Department['orderingMode'] })}>{['seniority', 'qualification', 'preference', 'rotation'].map((k) => <option key={k}>{k}</option>)}</select></Field>
            <Field label="Demand driver"><input value={editing.demandDriver} onChange={(e) => setEditing({ ...editing, demandDriver: e.target.value })} /></Field>
            <Field label="Units per staff"><input type="number" value={editing.unitsPerStaff} onChange={(e) => setEditing({ ...editing, unitsPerStaff: Number(e.target.value) })} /></Field>
            <Field label="Geofence label"><input value={editing.geofence.label} onChange={(e) => setEditing({ ...editing, geofence: { ...editing.geofence, label: e.target.value } })} /></Field>
            <Field label="Geofence radius (m)"><input type="number" value={editing.geofence.radiusM} onChange={(e) => setEditing({ ...editing, geofence: { ...editing.geofence, radiusM: Number(e.target.value) } })} /></Field>
            <Field label="IP allow-list (CIDR)"><input value={editing.ipAllow} onChange={(e) => setEditing({ ...editing, ipAllow: e.target.value })} /></Field>
          </div>
        </Modal>
      )}
    </>
  );
}

function RolesAdmin() {
  const { s, act } = useStore();
  const roles = Object.keys(ROLE_LABEL) as RoleKey[];
  return (
    <Card title="Role-based access control">
      <div className="table-scroll">
        <table className="tbl matrix">
          <thead><tr><th>Permission</th>{roles.map((r) => <th key={r}>{ROLE_LABEL[r]}</th>)}</tr></thead>
          <tbody>
            {ALL_PERMISSIONS.map((p) => (
              <tr key={p}><td><code>{p}</code></td>
                {roles.map((r) => (
                  <td key={r} className="center">
                    <input type="checkbox" disabled={r === 'sysAdmin'} checked={s.permissions[r].includes(p)} onChange={(e) => act('Permission changed', (d) => { d.permissions[r] = e.target.checked ? [...d.permissions[r], p] : d.permissions[r].filter((x) => x !== p); }, { category: 'Security', detail: `${ROLE_LABEL[r]} ${e.target.checked ? '+' : '−'} ${p}` })} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">Employees always have self-service (own schedule, bids, swaps, clock, leave). System Admin always has every permission. Supervisor and department admin data is also limited to their delegated department scope.</p>
    </Card>
  );
}

function Delegation() {
  const { s, act, toast } = useStore();
  const admins = s.employees.filter((e) => e.role !== 'employee');
  const [promote, setPromote] = useState({ empId: '', role: 'supervisor' as RoleKey });
  return (
    <Card title="Delegated administration">
      <table className="tbl">
        <thead><tr><th>User</th><th>Role</th><th>Department scope</th></tr></thead>
        <tbody>{admins.map((a) => (
          <tr key={a.id}>
            <td><b>{a.name}</b><div className="muted small">{a.title}</div></td>
            <td><select value={a.role} onChange={(e) => act('Role changed', (d) => { d.employees.find((x) => x.id === a.id)!.role = e.target.value as RoleKey; }, { category: 'Security', detail: `${a.name} → ${e.target.value}` })}>{(Object.keys(ROLE_LABEL) as RoleKey[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></td>
            <td>
              <div className="chips">
                {s.departments.map((d) => (
                  <label key={d.id} className="chip-check"><input type="checkbox" checked={a.scopeDeptIds.includes(d.id)} onChange={(e) => act('Scope changed', (st) => { const x = st.employees.find((y) => y.id === a.id)!; x.scopeDeptIds = e.target.checked ? [...x.scopeDeptIds, d.id] : x.scopeDeptIds.filter((y) => y !== d.id); }, { category: 'Security', detail: `${a.name} ${e.target.checked ? '+' : '−'} ${d.name}` })} />{d.name}</label>
                ))}
                {a.scopeDeptIds.length === 0 && <Badge tone="purple">All departments</Badge>}
              </div>
            </td>
          </tr>
        ))}</tbody>
      </table>
      <div className="row gap">
        <select value={promote.empId} onChange={(e) => setPromote({ ...promote, empId: e.target.value })}><option value="">Grant access to an employee…</option>{s.employees.filter((e) => e.role === 'employee').map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
        <select value={promote.role} onChange={(e) => setPromote({ ...promote, role: e.target.value as RoleKey })}>{(Object.keys(ROLE_LABEL) as RoleKey[]).filter((r) => r !== 'employee').map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
        <button className="btn small" disabled={!promote.empId} onClick={() => { act('Delegated admin granted', (d) => { const x = d.employees.find((y) => y.id === promote.empId)!; x.role = promote.role; const pa = primaryAssignment(x); x.scopeDeptIds = pa ? [posById(d, pa.positionId).departmentId] : []; }, { category: 'Security', detail: `${empById(s, promote.empId)?.name} → ${promote.role}` }); toast('Access granted, scoped to their home department'); }}>Grant</button>
      </div>
    </Card>
  );
}

function SecurityAdmin() {
  const { s, act } = useStore();
  const sec = s.security;
  const set = (label: string, fn: (x: typeof sec) => void) => act(label, (d) => fn(d.security), { category: 'Security' });
  return (
    <div className="grid2">
      <Card title="Single sign-on">
        <Toggle checked={sec.sso.enabled} onChange={(v) => set('SSO toggled', (x) => { x.sso.enabled = v; })} label="Enable SSO" />
        <div className="form-grid">
          <Field label="Protocol"><select value={sec.sso.protocol} onChange={(e) => set('SSO protocol', (x) => { x.sso.protocol = e.target.value as 'OIDC'; })}><option>SAML 2.0</option><option>OIDC</option></select></Field>
          <Field label="Identity provider"><select value={sec.sso.idp} onChange={(e) => set('SSO IdP', (x) => { x.sso.idp = e.target.value; })}>{['Okta', 'Microsoft Entra ID', 'Ping Identity', 'Google Workspace', 'ADFS'].map((i) => <option key={i}>{i}</option>)}</select></Field>
          <Field label="SP entity ID / redirect"><input value={sec.sso.entityId} onChange={(e) => set('SSO entity', (x) => { x.sso.entityId = e.target.value; })} /></Field>
        </div>
        <Toggle checked={sec.sso.enforce} onChange={(v) => set('SSO enforce', (x) => { x.sso.enforce = v; })} label="Enforce SSO (disable password login)" />
      </Card>
      <Card title="Multi-factor authentication">
        <Toggle checked={sec.mfa.required} onChange={(v) => set('MFA required', (x) => { x.mfa.required = v; })} label="Require MFA for all users" />
        <div className="chips">{['Authenticator app', 'WebAuthn / passkey', 'SMS (fallback)', 'Email code'].map((m) => (
          <label key={m} className="chip-check"><input type="checkbox" checked={sec.mfa.methods.includes(m)} onChange={(e) => set('MFA methods', (x) => { x.mfa.methods = e.target.checked ? [...x.mfa.methods, m] : x.mfa.methods.filter((y) => y !== m); })} />{m}</label>
        ))}</div>
        <Field label="Session timeout (minutes)"><input type="number" value={sec.sessionTimeoutMin} onChange={(e) => set('Session timeout', (x) => { x.sessionTimeoutMin = Number(e.target.value); })} /></Field>
        <Field label="Admin IP allow-list (CIDR, comma-separated)"><input value={sec.ipAllowlist} onChange={(e) => set('IP allow-list', (x) => { x.ipAllowlist = e.target.value; })} placeholder="Leave empty to allow all" /></Field>
      </Card>
      <Card title="SCIM user provisioning">
        <Toggle checked={sec.scim.enabled} onChange={(v) => set('SCIM toggled', (x) => { x.scim.enabled = v; })} label="Enable SCIM 2.0" />
        <Field label="Endpoint"><input readOnly value={sec.scim.endpoint} /></Field>
        <p className="small">Bearer token: ••••{sec.scim.tokenLast4} <button className="link" onClick={() => set('SCIM token rotated', (x) => { x.scim.tokenLast4 = Math.random().toString(36).slice(-4); })}>rotate</button></p>
      </Card>
      <Card title="Compliance & data">
        <ul className="plain small">
          <li>Data residency: <b>{sec.dataResidency}</b></li>
          <li>Tenant isolation · encryption at rest (AES-256) and in transit (TLS 1.2+)</li>
          <li>Controls support FERPA · HIPAA · CJIS · GDPR · CCPA</li>
          <li>Accessibility: WCAG 2.1 AA / 2.2 AA · Section 508 · VPAT available</li>
          <li>Immutable audit trail: {s.audit.length} events retained</li>
        </ul>
      </Card>
    </div>
  );
}

function Integrations() {
  const { s, act, toast } = useStore();
  const [cfgI, setCfgI] = useState<Integration | null>(null);
  const tone = { Connected: 'green', Error: 'red', Paused: 'amber', 'Not configured': 'gray' } as const;
  const upd = (id: string, label: string, fn: (i: Integration) => void) => act(label, (d) => fn(d.integrations.find((x) => x.id === id)!), { category: 'Integrations' });
  return (
    <>
      <p className="muted">REST & SOAP APIs, webhooks, event-driven sync, SFTP, SCIM and OAuth 2.0, with field mapping and monitoring.</p>
      <div className="integ-grid">
        {s.integrations.map((i) => (
          <Card key={i.id} title={i.name} actions={<Badge tone={tone[i.status]}>{i.status}</Badge>}>
            <div className="muted small">{i.category} · {i.method}{i.lastSync && ` · last sync ${fmtDateTime(i.lastSync)}`}</div>
            <ul className="log">{i.log.slice(0, 3).map((l, k) => <li key={k} className={l.ok ? '' : 'err-text'}>{l.ok ? '✓' : '✕'} {l.msg}</li>)}</ul>
            <div className="row gap wrap">
              <button className="btn tiny" onClick={() => { upd(i.id, 'Connection tested', (x) => { const ok = x.status !== 'Error'; x.log.unshift({ at: nowISO(), ok, msg: ok ? `OAuth 2.0 token OK · ${x.method} endpoint reachable (142 ms)` : 'Handshake failed: device TC-07 unreachable' }); }); toast('Connection test complete'); }}>Test</button>
              {i.status !== 'Not configured' && <button className="btn tiny" onClick={() => { upd(i.id, 'Sync run', (x) => { x.lastSync = nowISO(); x.status = 'Connected'; x.log.unshift({ at: nowISO(), ok: true, msg: `Sync complete · ${Math.floor(Math.random() * 20)} records` }); }); toast(`${i.name} synced`); }}>Sync now</button>}
              {i.status === 'Connected' && <button className="btn tiny ghost" onClick={() => upd(i.id, 'Integration paused', (x) => { x.status = 'Paused'; })}>Pause</button>}
              {i.status === 'Paused' && <button className="btn tiny ghost" onClick={() => upd(i.id, 'Integration resumed', (x) => { x.status = 'Connected'; })}>Resume</button>}
              <button className="btn tiny ghost" onClick={() => setCfgI(structuredClone(i))}>Configure</button>
            </div>
          </Card>
        ))}
      </div>
      {cfgI && (
        <Modal title={`Configure ${cfgI.name}`} onClose={() => setCfgI(null)} footer={<><button className="btn ghost" onClick={() => setCfgI(null)}>Cancel</button><button className="btn primary" onClick={() => { act('Integration configured', (d) => { const i = d.integrations.findIndex((x) => x.id === cfgI.id); d.integrations[i] = { ...cfgI, status: cfgI.status === 'Not configured' ? 'Connected' : cfgI.status, lastSync: nowISO() }; }, { category: 'Integrations', detail: cfgI.name }); setCfgI(null); toast('Saved and connected'); }}>Save & connect</button></>}>
          <div className="form-grid">
            <Field label="Connection method"><select value={cfgI.method} onChange={(e) => setCfgI({ ...cfgI, method: e.target.value as Integration['method'] })}>{['REST', 'SOAP', 'SFTP', 'Webhook', 'SCIM', 'Event stream'].map((m) => <option key={m}>{m}</option>)}</select></Field>
            <Field label="Auth"><select defaultValue="OAuth 2.0 client credentials"><option>OAuth 2.0 client credentials</option><option>API key</option><option>SSH key (SFTP)</option><option>Mutual TLS</option></select></Field>
          </div>
          <h4>Field mapping</h4>
          <table className="tbl"><tbody>
            {cfgI.mapping.map((m, k) => (
              <tr key={k}><td><input value={m.from} onChange={(e) => { const mp = [...cfgI.mapping]; mp[k] = { ...m, from: e.target.value }; setCfgI({ ...cfgI, mapping: mp }); }} /></td><td>→</td><td><input value={m.to} onChange={(e) => { const mp = [...cfgI.mapping]; mp[k] = { ...m, to: e.target.value }; setCfgI({ ...cfgI, mapping: mp }); }} /></td><td><button className="link" onClick={() => setCfgI({ ...cfgI, mapping: cfgI.mapping.filter((_, j) => j !== k) })}>✕</button></td></tr>
            ))}
          </tbody></table>
          <button className="btn small" onClick={() => setCfgI({ ...cfgI, mapping: [...cfgI.mapping, { from: '', to: '' }] })}>+ mapping</button>
        </Modal>
      )}
    </>
  );
}

function ApiAdmin() {
  const { s, act, toast } = useStore();
  const [url, setUrl] = useState('');
  const [keyName, setKeyName] = useState('');
  const [shown, setShown] = useState<string | null>(null);
  const EVENTS = ['shift.created', 'shift.offered', 'shift.awarded', 'timesheet.locked', 'leave.approved', 'payroll.exported', 'employee.updated'];
  const hookLog = s.integrations.find((i) => i.method === 'Webhook')?.log ?? [];
  return (
    <div className="grid2">
      <Card title="Outbound webhooks">
        {s.webhooks.map((w) => (
          <div key={w.id} className="hook">
            <div className="row between"><code>{w.url}</code><Toggle checked={w.active} onChange={(v) => act('Webhook toggled', (d) => { d.webhooks.find((x) => x.id === w.id)!.active = v; }, { category: 'Integrations' })} /></div>
            <div className="chips">{EVENTS.map((ev) => <label key={ev} className="chip-check"><input type="checkbox" checked={w.events.includes(ev)} onChange={(e) => act('Webhook events', (d) => { const x = d.webhooks.find((y) => y.id === w.id)!; x.events = e.target.checked ? [...x.events, ev] : x.events.filter((y) => y !== ev); }, { category: 'Integrations' })} />{ev}</label>)}</div>
            <div className="muted small">Signing secret ••••{w.secretLast4} (HMAC-SHA256)</div>
          </div>
        ))}
        <div className="row gap"><input className="grow" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} /><button className="btn small" disabled={!url.startsWith('https://')} onClick={() => { act('Webhook added', (d) => { d.webhooks.push({ id: uid('wh'), url, events: ['shift.awarded'], active: true, secretLast4: Math.random().toString(36).slice(-4) }); }, { category: 'Integrations', detail: url }); setUrl(''); }}>Add</button></div>
        <h4>Recent deliveries</h4>
        <ul className="log">{hookLog.slice(0, 6).map((l, i) => <li key={i}>✓ {fmtDateTime(l.at)} {l.msg}</li>)}{hookLog.length === 0 && <li className="muted">No deliveries yet. Offer a shift or export payroll.</li>}</ul>
      </Card>
      <Card title="API keys">
        <table className="tbl"><thead><tr><th>Name</th><th>Key</th><th>Scopes</th><th>Created</th><th /></tr></thead>
          <tbody>{s.apiKeys.map((k) => <tr key={k.id}><td>{k.name}</td><td><code>sk_live_••••{k.last4}</code></td><td className="small">{k.scopes.join(', ')}</td><td>{k.created}</td><td><button className="link" onClick={() => act('API key revoked', (d) => { d.apiKeys = d.apiKeys.filter((x) => x.id !== k.id); }, { category: 'Security', detail: k.name })}>revoke</button></td></tr>)}</tbody>
        </table>
        <div className="row gap"><input className="grow" placeholder="Key name" value={keyName} onChange={(e) => setKeyName(e.target.value)} /><button className="btn small" disabled={!keyName} onClick={() => {
          const full = `sk_live_${Array.from({ length: 32 }, () => 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 56)]).join('')}`;
          act('API key created', (d) => { d.apiKeys.push({ id: uid('k'), name: keyName, created: today(), last4: full.slice(-4), scopes: ['read:schedule', 'read:time', 'write:punches'] }); }, { category: 'Security', detail: keyName });
          setShown(full); setKeyName(''); toast('Key created. Copy it now; it is shown only once.');
        }}>Generate</button></div>
        {shown && <p className="note">New key: <code>{shown}</code></p>}
        <h4>API reference</h4>
        <ul className="plain small mono">
          <li>GET /v1/shifts?department=&amp;from=&amp;to=</li><li>POST /v1/shifts/{'{id}'}/award</li><li>POST /v1/punches</li><li>GET /v1/timesheets?week=&amp;status=locked</li><li>GET /v1/employees · SCIM /scim/v2/Users</li><li>SOAP /ws/PayrollExport?wsdl</li>
        </ul>
      </Card>
    </div>
  );
}

function Bulk() {
  const { s, act, toast } = useStore();
  const [text, setText] = useState('name,email,type,position,rate\nJordan Lee,jordan.lee@riverbend.example,Part-time,Pool Attendant,16.50\nPat Morgan,,Seasonal,Lifeguard,18.25');
  const lines = text.trim().split(/\r?\n/).slice(1).filter(Boolean).map((l) => l.split(',').map((x) => x.trim()));
  const preview = lines.map(([name, email, type, position, rate]) => {
    const pos = s.positions.find((p) => p.name.toLowerCase() === (position ?? '').toLowerCase());
    const errs = [!name && 'name missing', !WORKER_TYPES.includes(type as WorkerType) && `bad type "${type}"`, !pos && `unknown position "${position}"`, !(Number(rate) > 0) && 'bad rate'].filter(Boolean) as string[];
    return { name, email, type, pos, rate: Number(rate), errs };
  });
  const valid = preview.filter((p) => !p.errs.length);
  const exportEmployees = () => download('employees.csv', toCSV([['id', 'badge', 'name', 'email', 'type', 'status', 'primary_position', 'department', 'rate', 'seniority_date'], ...s.employees.map((e) => { const a = primaryAssignment(e); return [e.id, e.badge, e.name, e.email, e.type, e.status, a ? posById(s, a.positionId).name : '', a ? deptById(s, posById(s, a.positionId).departmentId).name : '', a?.payRate ?? '', e.seniorityDate]; })]), 'text/csv');
  const exportShifts = () => download('shifts.csv', toCSV([['id', 'date', 'start', 'end', 'department', 'position', 'employee', 'status'], ...s.shifts.map((x) => [x.id, x.date, x.start, x.end, deptById(s, posById(s, x.positionId).departmentId).name, posById(s, x.positionId).name, empById(s, x.employeeId)?.name ?? '', x.status])]), 'text/csv');
  return (
    <div className="grid2">
      <Card title="Import employees (CSV)">
        <textarea rows={8} className="mono" value={text} onChange={(e) => setText(e.target.value)} />
        <input type="file" accept=".csv,text/csv" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); }} />
        <table className="tbl small"><thead><tr><th>Name</th><th>Type</th><th>Position</th><th>Rate</th><th>Validation</th></tr></thead>
          <tbody>{preview.map((p, i) => <tr key={i}><td>{p.name}</td><td>{p.type}</td><td>{p.pos?.name ?? '—'}</td><td>{p.rate}</td><td>{p.errs.length ? <span className="err-text">{p.errs.join('; ')}</span> : <Badge tone="green">OK</Badge>}</td></tr>)}</tbody>
        </table>
        <button className="btn primary" disabled={!valid.length} onClick={() => {
          act('Bulk import', (d) => {
            for (const p of valid) {
              const dept = deptById(d, p.pos!.departmentId);
              d.employees.push({ id: uid('e'), badge: `B${6000 + d.employees.length}`, pin: String(3000 + d.employees.length), name: p.name, email: p.email || `${p.name.toLowerCase().replace(/\s+/g, '.')}@riverbend.example`, phone: '', type: p.type as WorkerType, status: 'Onboarding', hireDate: today(), seniorityDate: today(), assignments: [{ id: uid('as'), positionId: p.pos!.id, payRate: p.rate, primary: true }], credentials: [], balances: { Vacation: 0, Sick: 0, Comp: 0, Parental: 0, FMLA: 0 }, accrual: { Vacation: 2, Sick: 1.5, Comp: 0, Parental: 0, FMLA: 0 }, preferences: { prefersNights: false, unavailableDays: [] }, language: 'en', notify: { push: true, sms: true, email: true }, custom: {}, checklist: [{ task: 'Offer letter signed', done: false }, { task: 'Credentials verified', done: false }], fitness: [], role: 'employee', scopeDeptIds: [], entityId: dept.entityId });
            }
          }, { category: 'Admin', detail: `${valid.length} employees` });
          toast(`${valid.length} employees imported (status: Onboarding)`);
        }}>Import {valid.length} valid rows</button>
      </Card>
      <Card title="Export">
        <div className="row gap wrap">
          <button className="btn" onClick={exportEmployees}>Employees CSV</button>
          <button className="btn" onClick={exportShifts}>Shifts CSV</button>
          <button className="btn" onClick={() => download('shiftora-tenant-backup.json', JSON.stringify(s, null, 2), 'application/json')}>Full tenant JSON</button>
          <button className="btn ghost" onClick={() => download('employee_import_template.csv', 'name,email,type,position,rate\n', 'text/csv')}>Import template</button>
        </div>
      </Card>
    </div>
  );
}

function LocaleAdmin() {
  const { s, act, money, date } = useStore();
  const l = s.locale;
  const set = (label: string, fn: (x: typeof l) => void) => act(label, (d) => fn(d.locale), { category: 'Admin' });
  return (
    <Card title="Localization">
      <div className="form-grid four">
        <Field label="Default language (manager UI)"><select value={l.language} onChange={(e) => set('Language', (x) => { x.language = e.target.value as 'en'; })}><option value="en">English</option><option value="es">Español</option></select></Field>
        <Field label="Date format"><select value={l.dateFormat} onChange={(e) => set('Date format', (x) => { x.dateFormat = e.target.value as 'MM/DD/YYYY'; })}><option>MM/DD/YYYY</option><option>DD/MM/YYYY</option><option>YYYY-MM-DD</option></select></Field>
        <Field label="Currency"><select value={l.currency} onChange={(e) => set('Currency', (x) => { x.currency = e.target.value as 'USD'; })}><option>USD</option><option>CAD</option><option>EUR</option><option>GBP</option></select></Field>
        <Field label="Time zone"><select value={l.timezone} onChange={(e) => set('Time zone', (x) => { x.timezone = e.target.value; })}>{['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Toronto', 'Europe/London'].map((z) => <option key={z}>{z}</option>)}</select></Field>
      </div>
      <p>Preview: {date(today())} · {money(1234.5, 2)}</p>
      <p className="muted small">Employees each pick their own language in their profile. Notifications and the self-service app use it.</p>
    </Card>
  );
}

function AuditLog() {
  const { s } = useStore();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const cats = Array.from(new Set(s.audit.map((a) => a.category)));
  const list = s.audit.filter((a) => (!cat || a.category === cat) && (!q || `${a.action} ${a.detail ?? ''} ${empById(s, a.actorId)?.name ?? ''}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <>
      <div className="toolbar">
        <input placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All categories</option>{cats.map((c) => <option key={c}>{c}</option>)}</select>
        <span className="muted">{list.length} events</span>
        <span className="spacer" />
        <button className="btn" onClick={() => download('audit-log.csv', toCSV([['timestamp', 'actor', 'category', 'action', 'detail'], ...list.map((a) => [a.at, empById(s, a.actorId)?.name ?? a.actorId, a.category, a.action, a.detail ?? ''])]), 'text/csv')}>Export CSV</button>
      </div>
      <table className="tbl">
        <thead><tr><th>Timestamp</th><th>Actor</th><th>Category</th><th>Action</th><th>Detail</th></tr></thead>
        <tbody>{list.slice(0, 300).map((a) => <tr key={a.id}><td className="nowrap">{fmtDateTime(a.at)}</td><td>{empById(s, a.actorId)?.name ?? a.actorId}</td><td><Badge>{a.category}</Badge></td><td>{a.action}</td><td className="small">{a.detail}</td></tr>)}</tbody>
      </table>
    </>
  );
}
