<div align="center">

# Shiftora: Workforce Management MVP

**Every shift covered. Every rule checked.**
A working, browser-only MVP of SDLC Corp's Shiftora: scheduling, open-shift bidding, time & attendance, leave, labor-rule compliance, overtime, labor cost and payroll prep for 24/7 and unionized workforces.

[![React](https://img.shields.io/badge/React-18-149ECA?logo=react&logoColor=white)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Vite](https://img.shields.io/badge/Vite-5-646CFF?logo=vite&logoColor=white)](https://vitejs.dev)
[![E2E](https://img.shields.io/badge/E2E-92%2F92%20passing-2EA043?logo=playwright&logoColor=white)](#testing)
[![Backend](https://img.shields.io/badge/backend-none%20(localStorage)-6E7781)](#architecture)
[![Status](https://img.shields.io/badge/status-MVP%20%2F%20demo-FF7A1A)](#mvp-vs-the-shiftora-product)
[![i18n](https://img.shields.io/badge/i18n-EN%20%7C%20ES-8250DF)](#feature-tour)
[![Product](https://img.shields.io/badge/Product-Shiftora%20by%20SDLC%20Corp-FF7A1A)](https://sdlccorp.com/products/shiftora/)

**[Shiftora product page](https://sdlccorp.com/products/shiftora/)** · **[Book a demo](https://sdlccorp.com/contact-us/)** · **[SDLC Corp](https://sdlccorp.com/)** · **[Other SDLC Corp products](https://sdlccorp.com/products/)**

![Shiftora dashboard](docs/screenshots/01-dashboard.png)

</div>

---

## Contents

- [What this is](#what-this-is)
- [Quick start](#quick-start)
- [Demo personas](#demo-personas)
- [Feature tour](#feature-tour) (with screenshots)
- [MVP vs the Shiftora product](#mvp-vs-the-shiftora-product)
- [Architecture](#architecture)
- [Testing](#testing)
- [Known limitations](#known-limitations)
- [Roadmap to production](#roadmap-to-production)
- [Links & resources](#links--resources)
- [Repository topics](#repository-topics)

---

## What this is

This is a clickable, functional reference build of the modules described on the [Shiftora product page](https://sdlccorp.com/products/shiftora/). It covers the whole workforce loop:

```
workforce record → forecast → schedule (rule-checked) → open shifts & bidding → clock-in
      → exceptions → timesheet approval (supervisor → payroll → lock) → overtime & premiums
      → labor cost vs budget/grants → payroll export (ADP · UKG · Tyler Munis · Paychex · GL)
```

The labor rules, overtime and pay calculations, eligibility ranking, approvals and exports are real logic running in the browser. External systems (SMS, SSO, payroll APIs, time clocks) are simulated, and every simulated call is written to the integration, notification and audit logs. The demo data is fictional (Riverbend Health System and City of Riverbend) and is generated relative to today's date, so the demo always looks current.

## Quick start

**Requirements:** Node.js 18+ (developed on Node 24).

```bash
npm install
npm run dev            # → http://localhost:5173
```

| Script | What it does |
|---|---|
| `npm run dev` | Start the Vite dev server |
| `npm run build` | Type-check and build a production bundle into `dist/` |
| `npm run preview` | Serve the production build |
| `npm run typecheck` | TypeScript only |
| `npm run test:e2e` | Run the 92-check end-to-end suite against a running dev server (uses installed Edge; set `BROWSER_CHANNEL=chrome` for Chrome) |
| `npm run screenshots` | Regenerate everything in `docs/screenshots/` |

State is saved to `localStorage`. To start over, click **Reset demo data** in the page footer.

## Demo personas

Switch persona with the name menu in the top-right corner. Each persona gets different navigation, permissions and department scope.

| Persona | Role | Sees |
|---|---|---|
| **Robert Hayes** (default) | Supervisor: Nurse Manager | 4 West Med-Surg and Float Pool |
| **Mike Torres** | Supervisor: Battalion Chief | Fire Station 12 – EMS |
| **Kara Jensen** | Department Admin | Riverside Aquatic Center |
| **Lisa Nguyen** | Payroll | Timesheet payroll approval, lock, exports |
| **Dana Whitaker** | System Admin | Everything, including Administration |
| **Any employee** | Self-service | Mobile-style app: schedule, bids, swaps, clock, leave |

> Rosa Delgado, Sofia Alvarez, Emma Davis, Carmen Ortiz and Daniel Reyes use Spanish, so their app and notifications appear in Spanish.

---

## Feature tour

### Dashboard
A greeting with a week-over-week range selector, followed by four main widgets:
- **Staffing pipeline:** required → scheduled → filled → worked → approved, with conversion and drop-off on hover.
- **Ask Shiftora:** a question bar that answers from live data (overtime, open shifts, coverage, credentials, labor cost, leave).
- **Labor-cost breakdown.**
- **Fill-rate and clock-in charts, plus an on-time insight.**

Below them sit KPI tiles that drill into each module, a department status board, predictive alerts and the audit feed.

<p align="center"><img src="docs/screenshots/02-ask-shiftora.png" width="85%" alt="Staffing pipeline and Ask Shiftora"></p>

### Scheduling
- **Weekly grid:** drag and drop shifts between people and days, or onto the open row to release them. The coverage row checks minimum staffing.
- **Building shifts:** templates (12 h, 8 h, 24 h tour, split, on-call) and a rotation generator (fixed, 2-2-3, 4/4, 24/48, Kelly, weekends, split).
- **AI draft:** fills open shifts, and you approve each assignment along with its stated reasons.
- **Publishing:** each publish stores a snapshot and notifies the affected staff. Version history supports restoring an earlier publish.

| Weekly schedule | Shift editor with hard stop |
|---|---|
| ![Schedule](docs/screenshots/03-schedule.png) | ![Shift editor](docs/screenshots/04-shift-editor-hard-stop.png) |

The shift editor runs every labor rule as you edit and ranks the eligible pool by the department's union-agreement ordering. A **hard stop** (here, an expired BLS certification) can only be overridden with a reason. Each override is logged and routed to compliance review.

### Open shifts & bidding
Vacancies are detected from sick calls, approved leave, forecast spikes and below-minimum staffing. The **fill console** ranks the qualified pool by seniority, qualification, preference or rotation, as the department's CBA specifies, and breaks ties to equalize overtime. You then:
- Offer the shift to a top-N call-out list by push, SMS or email.
- Collect bids.
- Award it.

Every step is audited.

![Open shifts](docs/screenshots/05-open-shifts.png)

### Forecasting & planning
Each department has a demand driver (patient census, 911 call volume, pool attendance) plus an event calendar. A what-if slider adjusts demand, and every recommendation lists its reasons. **Nothing is posted until a manager approves it**, and approval creates the matching open shifts.

<p align="center"><img src="docs/screenshots/06-forecast.png" width="85%" alt="Forecast"></p>

### Time & attendance
Supported punch methods:
- Web clock with an IP allow-list
- Mobile GPS with a geofence and offline capture
- Kiosk by badge, QR code or PIN
- Time clock, badge reader and biometric

Exceptions are flagged automatically: no-shows, late in, early out, missing punches, unscheduled punches, geofence or IP violations, and unapproved overtime. Timesheets are viewed daily, weekly or biweekly and pass **supervisor → payroll → lock**. Punch edits require a reason and are audited.

| Timesheets | Time clock / kiosk |
|---|---|
| ![Timesheets](docs/screenshots/07-timesheets.png) | ![Time clock](docs/screenshots/08-time-clock.png) |

### Leave & PTO · Approvals
Leave types are vacation, sick, comp time, parental and **FMLA**, including intermittent FMLA, with accruals and balance adjustments. **Staffing impact is shown before you approve**, and approved leave releases the affected shifts to the open pool. Approvals are multi-step workflows defined without code (for example, overtime approval goes to the supervisor and then the budget owner), and each step is routed by role and department scope.

| Leave with staffing impact | Approval workflows |
|---|---|
| ![Leave](docs/screenshots/09-leave.png) | ![Approvals](docs/screenshots/11-approvals.png) |

### Labor cost & overtime
- Shifts are costed with pay rates, OT and DT multipliers, night, weekend and holiday differentials, shift premiums and **grant allocations**.
- Projected cost, including the exposure from open shifts, is tracked against weekly budgets.
- An interactive overtime calculator applies the live pay rules.
- An overtime equalization board ranks staff and shows predictive alerts.

<p align="center"><img src="docs/screenshots/10-labor-cost.png" width="85%" alt="Labor cost"></p>

### People
One record per worker across all eight worker types, holding several job assignments, each with its own pay rate. Each record also covers credentials with expiry tracking, fitness-for-duty history, preferences and custom fields. The section also has transfers with effective dates, onboarding and offboarding checklists, an org hierarchy (entity → division → department → position) and a credential matrix with renewal reminders.

| Directory | Org hierarchy |
|---|---|
| ![People](docs/screenshots/12-people.png) | ![Org hierarchy](docs/screenshots/13-org-hierarchy.png) |

### Payroll prep
Approved and locked hours are mapped to pay codes and GL accounts, with editable code mapping for each target system. The app then generates **real export files**:

| Target | Output |
|---|---|
| ADP Workforce Now | `ADP_EPI_<period>.csv` |
| UKG Pro | `UKG_Import_<period>.csv` |
| Tyler Munis | `MUNIS_TIME_<period>.txt` (pipe-delimited) |
| Paychex Flex | `Paychex_<period>.csv` |
| GL journal | `GL_Journal_<period>.csv` (balanced, with a grant column) |

![Payroll](docs/screenshots/19-payroll.png)

### Analytics
A report builder combines a measure, a dimension, a department filter and a date range. Clicking a bar drills down from entity to department, position and employee. Reports export to **PDF, CSV, Excel, Power BI and Tableau** (fact-table datasets), and saved reports can be scheduled for distribution.

![Analytics](docs/screenshots/14-analytics.png)

### No-code configuration
Labor rules sit in layers (Federal → State/Local → CBA/MOU → Worker status → Department), and each rule is either a **warning** or a **hard stop**. The same screen configures:
- Overtime and pay rules, including FLSA §7(k) work periods for fire and EMS.
- Differentials, premiums and holidays.
- Multi-step approval workflows.
- Custom fields on forms.

All edits happen in a **sandbox**. A rule tester compares sandbox results with production. Changes go live through **versioned releases with effective dates**, which can be rolled back.

| Labor rules | Approval workflows |
|---|---|
| ![Rules](docs/screenshots/15-rules.png) | ![Workflows](docs/screenshots/16-workflows.png) |

### Administration
- Tenants, entities and departments, with cost centers, GL accounts, minimum staffing, budgets, CBA bid ordering, geofences and IP allow-lists.
- RBAC permission matrix and delegated admins scoped to departments.
- SSO (SAML/OIDC), MFA, SCIM, session timeout and IP settings.
- Integrations: test, sync, pause and field mapping.
- Webhooks and API keys.
- Bulk CSV import and export, localization, and a searchable, exportable audit log.

| Integrations | Roles & permissions |
|---|---|
| ![Integrations](docs/screenshots/17-integrations.png) | ![RBAC](docs/screenshots/18-rbac.png) |

### Employee app (mobile and web)
The employee view can be shown as a phone preview or as a responsive web portal. Employees can see their next shift and hours, export their schedule as `.ics`, request swaps that are rule-checked before they go to the supervisor, call in sick (which creates an automatic vacancy), bid on shifts they qualify for, and clock in by GPS with a fitness-for-duty declaration for EMS staff. They can also request leave, upload credential renewals, and set their language and notification preferences.

<table>
<tr>
<td align="center"><img src="docs/screenshots/20-employee-mobile.png" alt="Employee home"><br><sub>Home</sub></td>
<td align="center"><img src="docs/screenshots/21-employee-pickup.png" alt="Pick up shifts"><br><sub>Pick up shifts (rule-checked)</sub></td>
<td align="center"><img src="docs/screenshots/22-employee-spanish.png" alt="Spanish UI"><br><sub>Spanish-speaking employee</sub></td>
</tr>
</table>

---

## MVP vs the Shiftora product

The comparison below is against the capabilities listed on the [Shiftora product page](https://sdlccorp.com/products/shiftora/).

**Legend:** ✅ implemented and working in the MVP · 🟡 simulated (the UI and logic are present, but no real external system is behind it) · ⬜ not in the MVP

### Product modules

| Product capability (as described) | MVP | How the MVP handles it |
|---|:---:|---|
| **Workforce record**: all worker types, several jobs per person with separate pay rates, org hierarchy, transfers, on/offboarding, directory | ✅ | 8 worker types, multi-assignment pay rates, entity → division → dept → position tree, effective-dated transfers, checklists, search and filter |
| **Scheduling**: drag and drop, templates, AI drafts | ✅ / 🟡 | Drag and drop and 9 templates are real. The "AI draft" is a **constraint-aware heuristic**, not an ML model |
| Fixed, rotating, split, overnight and on-call patterns | ✅ | 7 rotation generators, overnight and 24 h shifts, split and on-call templates |
| Conflicts and minimum staffing flagged while building; version history and audit trail | ✅ | Rules run on every edit, a coverage row shows staffing, every publish is a snapshot with restore, and every change is in the audit log |
| **Open shifts & bidding**: vacancy detection, eligible pool, CBA ordering, call-out offers, bid and award log | ✅ | Seniority, qualification, preference and rotation ordering with an OT-equalization tie-break |
| Offers by push, SMS and email | 🟡 | Messages are built per recipient, channel and language and appear in the delivery log; nothing leaves the browser |
| **Forecasting**: recommendations from sales, census, enrollment or event data, with reasons; manager approval; what-if slider | ✅ / 🟡 | The workflow, reasons, approval and what-if are real. **Demand is synthetic**: there are no EHR, CAD, POS or enrollment feeds |
| **Time & attendance**: web clock with IP rules | ✅ / 🟡 | IP allow-list logic is real; the client IP is typed in rather than detected |
| Mobile GPS (geofenced, offline) | 🟡 | Distance comes from a slider and offline capture is a toggle; geofence flagging is real |
| Kiosk badge, QR or PIN; physical time clocks; badge readers; biometrics | 🟡 | Badge and PIN lookup is real. Clocks, badge readers and biometrics are simulated methods |
| Exceptions, daily, weekly and biweekly timesheets, multi-level approval, locking before export | ✅ | Seven exception types, supervisor → payroll → lock, audited punch edits |
| **Leave & PTO**: vacation, sick, comp, parental, FMLA (including intermittent), accruals, staffing impact | ✅ | Approved leave also releases the affected shifts to the open pool |
| **Labor rules engine**: federal, state/local, CBA/MOU, worker status and department layers; warning or hard stop; logged overrides | ✅ | 12 rule types; overrides need a reason and start a compliance review workflow |
| **Overtime & pay rules**: daily, weekly, DT, FLSA work periods, equalization, budgets, predictive alerts | ✅ | §7(k) is pro-rated in weekly views (a simplification of the 28-day period) |
| **Fatigue & qualifications**: rest periods, hours of service, fitness-for-duty, credential checks at offer time, renewal reminders | ✅ / 🟡 | All checks are real. Reminders are sent on demand; there is no background scheduler |
| **Labor cost & payroll prep**: rates, premiums, differentials, grants, pay codes and GL | ✅ | Live costing against budgets, grant run-rates and a balanced GL journal |
| Export to ADP, UKG, Tyler and Paychex | ✅ / 🟡 | Real files are generated. Layouts are **illustrative**, not vendor-certified, and there is no API push |
| **Mobile**: native iOS and Android apps plus a responsive web portal | 🟡 / ⬜ | Responsive web portal and phone-frame preview. **No native apps** |
| **Notifications**: in-app, push, SMS, email, Teams and Outlook sync, multilingual | ✅ / 🟡 | In-app and `.ics` feeds are real; push, SMS, email and Teams are simulated. EN/ES templates; **Spanish UI is partial** |
| **Analytics**: dashboards with drill-down, custom reports, scheduled distribution, PDF/CSV/Excel/Power BI/Tableau | ✅ / 🟡 | Exports are real files (PDF via print, Excel via HTML-XLS, BI tools via CSV datasets). Scheduling is stored; "Send now" is simulated |
| **No-code configuration**: sandbox, effective-dated releases, versioning, overtime approval workflow | ✅ | Plus a rule tester (sandbox vs production) and rollback |
| **Administration**: multi-entity, RBAC, delegated admins, bulk import/export, localization, sandboxes, audit logs | ✅ | |
| Multi-tenant | 🟡 | Tenants can be listed and provisioned, but all data lives in one local store |

### Platform, integration and enterprise

| Product capability | MVP | Notes |
|---|:---:|---|
| REST and SOAP APIs | ⬜ | Endpoints are documented in the UI only; there is no server |
| Webhooks, event-driven sync, SFTP, SCIM, OAuth 2.0, middleware | 🟡 | Configuration, field mapping, test/sync and delivery logs are simulated |
| SSO (SAML 2.0, OIDC), MFA | 🟡 | Settings screens only; there is no real authentication (a persona switcher stands in for login) |
| Tenant isolation, encryption at rest | ⬜ | Browser `localStorage`; not suitable for real data |
| ISO 27001, SOC 2 Type 2, ISO 9001/22301/20000-1 | ⬜ | Organizational certifications held by SDLC Corp; not applicable to this demo |
| FERPA, HIPAA, CJIS, GDPR, CCPA controls | ⬜ | Out of scope for the MVP |
| WCAG 2.1/2.2 AA, Section 508, VPAT | ⬜ | Uses semantic roles and labels, but **has not been audited** |
| Implementation services (discover → go-live), SLA support, CSM | ⬜ | Services, not software |
| Pricing and licensing | ⬜ | Custom pricing per the product page; not modeled |
| "Twenty-nine modules" | — | The MVP covers the 13 capability areas above in **14 navigable modules** plus the employee app |

**Summary:** the MVP covers the product's whole operating loop with working business logic. What it lacks is the **platform**: a backend, real authentication, live integrations, native mobile apps, and compliance and accessibility certification.

---

## Architecture

```
┌───────────────────────── Browser ──────────────────────────┐
│  React 18 UI (pages/*)  ──act(action, mutate)──►  Store    │
│        ▲                                         │         │
│        │ derived views                           ▼         │
│  lib/engine.ts (pure functions)          localStorage      │
│   • rules engine          • pay / OT / differentials       │
│   • eligibility ranking   • coverage & exceptions          │
│   • labor cost & grants   • forecasting                    │
│  lib/actions.ts: approvals · notifications (i18n) · awards │
│                  · accruals · webhook log                  │
└────────────────────────────────────────────────────────────┘
```

- **No backend:** all state is a single typed `State` object persisted to `localStorage`.
- **Every mutation goes through `act()`**, which clones the state, applies the change and appends an audit entry.
- **The engine is pure TypeScript.** Rules, pay and eligibility are deterministic functions, so they are easy to move to a server.
- **Seed data** is generated relative to today by a constraint-aware greedy scheduler (rest periods, weekly caps, unavailability), with punches, leave, approvals and integrations.
- **Styling:** a single hand-written stylesheet; no UI framework.

```
src/
├── App.tsx                 shell, pill navigation, persona switcher, routing
├── store.tsx               state, persistence, permissions, audited act()
├── types.ts                domain model
├── i18n.ts                 EN / ES strings and notification templates
├── data/seed.ts            demo organisation and schedule generator
├── lib/
│   ├── engine.ts           rules, pay, eligibility, coverage, exceptions, forecast
│   ├── actions.ts          workflows, notifications, awards, accruals, webhooks
│   ├── dates.ts            date and time helpers
│   └── hooks.ts            scope-aware department hooks
├── components/
│   ├── ui.tsx              cards, modals, badges, tabs, toggles, exports
│   └── ShiftEditor.tsx     shared, rule-checked shift editor
└── pages/                  one file per module (15 files)
tests/e2e.cjs               92-check Playwright suite
scripts/screenshots.cjs     regenerates docs/screenshots
```

## Testing

`tests/e2e.cjs` drives a real browser (Edge or Chrome, via `playwright-core`) through every module as each persona, then checks the saved state after each action:

```bash
npm run dev          # terminal 1
npm run test:e2e     # terminal 2  →  92/92 passed · Console errors (0)
```

The suite covers access control, entity filtering, every dashboard widget, shift creation, hard-stop overrides, drag and drop, sick calls, rotations, the AI draft, publish and restore, offers, bids and awards, forecast approval, all eight punch paths with geofence and IP flags, timesheet approval and locking, all five payroll exports, leave and accruals, multi-step approvals, people lifecycle, analytics exports, notifications, sandbox config releases and rollback, every admin tab, the full employee app (including Spanish), persistence, and reset.

## Known limitations

- Data lives in one browser's `localStorage`. There is no sharing between users or devices.
- Login is replaced by a persona switcher, so there is no real authentication or authorization boundary.
- External delivery (SMS, push, email, Teams, SFTP, payroll APIs) is simulated and logged only.
- Payroll file layouts are illustrative and would need vendor certification.
- Forecast demand is synthetic, and the "AI" draft is heuristic.
- FLSA §7(k) overtime is pro-rated per week instead of being evaluated over the full work period.
- Spanish covers navigation, the employee app and notifications; some secondary labels remain in English.
- The Inter font loads from Google Fonts; offline, the system font is used.

## Roadmap to production

1. **Backend and data:** an API service with Postgres, plus multi-tenant isolation and row-level security; move `lib/engine.ts` server-side unchanged.
2. **Identity:** SAML/OIDC SSO, MFA and SCIM provisioning; RBAC enforced on the server.
3. **Messaging:** an SMS gateway, push (APNs/FCM), email and Teams/Graph calendar sync, with scheduled jobs for reminders and report distribution.
4. **Integrations:** certified payroll connectors, HRIS sync, time-clock event ingestion, a public REST API and webhooks.
5. **Mobile:** native iOS and Android apps (React Native), with offline punch queues and real GPS and biometrics.
6. **Forecasting:** real demand feeds (EHR ADT, CAD, POS, enrollment) and trained models.
7. **Compliance:** a WCAG 2.2 AA audit, a VPAT, and HIPAA/CJIS/FERPA controls; full i18n coverage.

---

## Links & resources

**Shiftora**
- [Shiftora: enterprise workforce management software](https://sdlccorp.com/products/shiftora/): the full product (scheduling, time & attendance, labor-rule compliance, payroll prep)
- [Book a Shiftora demo or request an estimate](https://sdlccorp.com/contact-us/)

**SDLC Corp**
- [SDLC Corp: AI, ERP & custom software development company](https://sdlccorp.com/)
- [Software products for automation & integration](https://sdlccorp.com/products/)
- [Custom software development services](https://sdlccorp.com/services/software-development/)
- [All services](https://sdlccorp.com/services/)
- [Case studies](https://sdlccorp.com/case-studies/)
- [About SDLC Corp](https://sdlccorp.com/about-us/)

**Standards referenced in this MVP**
- [Fair Labor Standards Act: overtime (U.S. DOL)](https://www.dol.gov/agencies/whd/overtime)
- [FLSA §7(k) for fire protection & law enforcement (U.S. DOL fact sheet #8)](https://www.dol.gov/agencies/whd/fact-sheets/8-flsa-police-firefighters)
- [Family and Medical Leave Act (U.S. DOL)](https://www.dol.gov/agencies/whd/fmla)
- [WCAG 2.2 (W3C)](https://www.w3.org/TR/WCAG22/)

---

## Repository topics

Suggested GitHub topics, up to GitHub's limit of 20:

`workforce-management` `shift-scheduling` `employee-scheduling` `time-and-attendance` `timekeeping` `labor-compliance` `overtime-calculation` `flsa` `union-scheduling` `healthcare-staffing` `public-safety` `payroll-integration` `leave-management` `hr-tech` `saas` `mvp` `react` `typescript` `vite` `playwright`

To apply them with the GitHub CLI once the repository exists:

```bash
gh repo edit --add-topic workforce-management,shift-scheduling,employee-scheduling,time-and-attendance,timekeeping,labor-compliance,overtime-calculation,flsa,union-scheduling,healthcare-staffing,public-safety,payroll-integration,leave-management,hr-tech,saas,mvp,react,typescript,vite,playwright
```

---

<sub>[Shiftora](https://sdlccorp.com/products/shiftora/) is a product of [SDLC Corp](https://sdlccorp.com/). This repository is a demonstration MVP. All organisations, people and figures in the demo data are fictional. Do not use it with real personal data.</sub>
