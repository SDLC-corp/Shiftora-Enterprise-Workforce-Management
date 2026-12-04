// End-to-end feature suite. Start the dev server (npm run dev), then run: npm run test:e2e
const { chromium } = require('playwright-core');
const path = require('path');
const SS = path.join(__dirname, '..', 'test-results');
require('fs').mkdirSync(SS, { recursive: true });
const BASE = process.env.BASE_URL || 'http://localhost:5173/';
const results = [];
const consoleErrors = new Set();
let page;

async function step(name, fn) {
  try {
    await fn();
    results.push(['PASS', name]);
  } catch (e) {
    results.push(['FAIL', name, String(e.message).split('\n')[0].slice(0, 220)]);
    try { await page.screenshot({ path: path.join(SS, `fail-${results.length}.png`), fullPage: false }); } catch {}
    await page.keyboard.press('Escape').catch(() => {});
  }
}
const toast = (text) => page.locator('.toast', { hasText: text }).first().waitFor({ timeout: 5000 });
const btn = (name, opts = {}) => page.getByRole('button', { name, ...opts });
const tab = (name) => page.getByRole('tab', { name });
const modal = () => page.locator('.modal');
async function persona(id) {
  await page.selectOption('.persona select', id);
  await page.waitForTimeout(250);
}
async function route(r) {
  await page.evaluate((x) => { location.hash = '#/' + x; }, r);
  await page.waitForTimeout(350);
}
async function closeModal() { await page.keyboard.press('Escape'); await page.waitForTimeout(150); }
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('shiftora-mvp-state-v3')));
async function expectDownload(clickFn, re) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 6000 }), clickFn()]);
  const name = dl.suggestedFilename();
  if (re && !re.test(name)) throw new Error(`unexpected filename ${name}`);
  return name;
}
function assert(c, msg) { if (!c) throw new Error(msg); }

(async () => {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
  page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror', (e) => consoleErrors.add('PAGEERROR ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.add(m.text().slice(0, 300)); });
  page.on('dialog', (d) => d.type() === 'prompt' ? d.accept('PALS') : d.accept());

  await page.goto(BASE);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('.topbar');

  // ───────── Access control & shell ─────────
  await step('Shell: nurse manager has no Administration link', async () => {
    await persona('u-nm');
    await page.locator('.more-btn').click();
    assert(await page.locator('.more-menu a', { hasText: 'Administration' }).count() === 0, 'admin link visible');
    assert(await page.locator('.pillnav a', { hasText: 'Schedule' }).count() === 1, 'schedule link missing');
    await page.locator('.more-btn').click();
  });
  await step('Shell: sys admin sees all 14 modules', async () => {
    await persona('u-admin');
    await page.locator('.more-btn').click();
    const n = (await page.locator('.pillnav a').count()) + (await page.locator('.more-menu a').count());
    assert(n === 14, `nav count ${n}`);
    await page.locator('.more-menu a', { hasText: 'Administration' }).click();
    await page.waitForTimeout(300);
    assert((await page.evaluate(() => location.hash)).includes('admin'), 'more menu nav failed');
  });
  await step('Shell: entity filter limits departments', async () => {
    await route('dashboard');
    await page.selectOption('.entity-select', 'e-city');
    await page.waitForTimeout(200);
    const tiles = await page.locator('.dept-tile').count();
    assert(tiles === 2, `tiles ${tiles}`);
    await page.selectOption('.entity-select', '');
  });

  // ───────── Dashboard ─────────
  await step('Dashboard: 8 KPIs + department board render', async () => {
    await route('dashboard');
    assert(await page.locator('.kpi').count() === 8, 'kpi count');
    assert(await page.locator('.dept-tile').count() === 4, 'tiles');
  });
  await step('Dashboard: send credential renewal reminders', async () => {
    await btn(/renewal reminders/).click();
    await toast('renewal reminders sent');
  });
  await step('Dashboard: emergency call-out broadcast', async () => {
    await btn(/Emergency call-out/).click();
    await btn(/Send to \d+ staff/).click();
    await toast('Broadcast sent');
  });
  await step('Dashboard: ask bar answers a question', async () => {
    await page.locator('.token', { hasText: '/overtime' }).click();
    await page.locator('.ask-answer').waitFor();
    await page.getByPlaceholder(/heading into overtime/).fill('which credentials expire soon?');
    await btn('Ask', { exact: true }).click();
    await page.locator('.ask-answer', { hasText: 'credentials' }).waitFor();
  });
  await step('Dashboard: pipeline column hover + drill', async () => {
    await page.locator('.fcol').nth(1).hover();
    await page.locator('.ftip').waitFor();
    await page.locator('.fcol').nth(1).click();
    await page.waitForTimeout(300);
    assert((await page.evaluate(() => location.hash)).includes('schedule'), 'pipeline drill failed');
    await route('dashboard');
  });
  await step('Dashboard: KPI drill-down navigates', async () => {
    await page.locator('.kpi', { hasText: 'Open shifts (7 days)' }).click();
    await page.waitForTimeout(300);
    assert((await page.evaluate(() => location.hash)).includes('openShifts'), 'no nav');
  });

  // ───────── Schedule ─────────
  await persona('u-nm');
  await step('Schedule: grid renders with coverage row', async () => {
    await route('schedule');
    await page.waitForSelector('table.sched');
    assert(await page.locator('table.sched tfoot td').count() === 8, 'coverage row');
    assert(await page.locator('.shift-chip').count() > 10, 'few chips');
  });
  await step('Schedule: create shift via editor', async () => {
    const before = (await state()).shifts.length;
    await btn('+ Shift', { exact: true }).click();
    await modal().locator('label.field', { hasText: 'Template' }).locator('select').selectOption('n12');
    await modal().locator('label.field', { hasText: 'Assigned to' }).locator('select').selectOption({ index: 1 });
    const save = modal().getByRole('button', { name: /save/i }).last();
    if ((await save.textContent()).includes('Override')) await modal().locator('textarea').fill('E2E override');
    await save.click();
    await toast('Shift created');
    await page.waitForTimeout(300);
    assert((await state()).shifts.length === before + 1, 'shift not stored');
  });
  await step('Schedule: hard-stop shows and override is logged', async () => {
    const chip = page.locator('.shift-chip.block').first();
    await chip.click();
    await modal().getByText('HARD STOP').first().waitFor();
    await modal().locator('textarea').fill('No qualified alternative – E2E');
    await btn('Override & save').click();
    await toast('Shift saved');
    await page.waitForTimeout(300);
    const st = await state();
    assert(st.audit.some((a) => a.action === 'Hard-stop override'), 'override not audited');
    assert(st.approvals.some((a) => a.kind === 'override'), 'override review not created');
  });
  await step('Schedule: drag & drop shift to the open row', async () => {
    const openBefore = await page.locator('tr.open-row .shift-chip').count();
    const src = page.locator('tbody tr:not(.open-row) .shift-chip:not(.ext):not(.block)').first();
    const cellIdx = await src.evaluate((el) => Array.from(el.closest('tr').children).indexOf(el.closest('td')));
    await src.dragTo(page.locator('tr.open-row td').nth(cellIdx));
    await page.waitForTimeout(400);
    const openAfter = await page.locator('tr.open-row .shift-chip').count();
    assert(openAfter === openBefore + 1, `open row ${openBefore} -> ${openAfter}`);
  });
  await step('Schedule: record sick call from editor', async () => {
    await page.locator('tbody tr:not(.open-row) .shift-chip:not(.ext)').first().click();
    await btn('Record sick call').click();
    await toast('open-shift pool');
  });
  await step('Schedule: rotation pattern generator', async () => {
    await btn(/Rotation pattern/).click();
    await btn(/Create \d+ shifts/).click();
    await toast('shifts created');
  });
  await step('Schedule: AI draft fills open shifts', async () => {
    const b = btn(/AI draft/);
    assert(await b.isEnabled(), 'AI draft disabled (no open shifts)');
    await b.click();
    await modal().locator('table tbody tr').first().waitFor();
    await btn(/Apply \d+ assignments/).click();
    await toast('filled from AI draft');
  });
  await step('Schedule: copy last week', async () => {
    await btn(/Copy last week/).click();
    await toast('copied from previous week');
  });
  await step('Schedule: publish creates new version & notifies', async () => {
    await btn('Publish', { exact: true }).click();
    await btn(/Publish & notify/).click();
    await toast('Published');
    await page.locator('.badge', { hasText: /Published v2/ }).waitFor();
  });
  await step('Schedule: version history restore', async () => {
    await btn(/History/).click();
    await modal().getByRole('button', { name: 'Restore' }).last().click();
    await toast('Restored v1');
  });
  await step('Schedule: week navigation & department switch', async () => {
    await btn('›', { exact: true }).click();
    await btn('This week').click();
    await page.locator('.page-actions select').first().selectOption('d-fp');
    await page.waitForTimeout(200);
    assert((await page.locator('.page-head').textContent()).includes('Float Pool'), 'dept not switched');
  });

  // ───────── Open shifts ─────────
  await step('Open shifts: list + fill console render', async () => {
    await route('openShifts');
    assert(await page.locator('.list-item').count() > 0, 'no open shifts');
    await page.getByText('Open shift fill console').waitFor();
  });
  await step('Open shifts: send offer to call-out list', async () => {
    await btn('Send offer').click();
    await toast('Offered to');
  });
  await step('Open shifts: simulate replies (bids)', async () => {
    await btn('Simulate replies').click();
    await toast('replied');
  });
  await step('Open shifts: award shift', async () => {
    const before = (await state()).shifts.filter((x) => !x.employeeId).length;
    await page.locator('table.pool button:has-text("Award"):enabled').first().click();
    await toast('Awarded to');
    await page.waitForTimeout(300);
    assert((await state()).shifts.filter((x) => !x.employeeId).length === before - 1, 'open count unchanged');
  });
  await step('Open shifts: scan for vacancies', async () => {
    await btn(/Scan for vacancies/).click();
    await page.locator('.toast').filter({ hasText: /vacanc|coverage meets/ }).first().waitFor();
  });

  // ───────── Forecast ─────────
  await step('Forecast: chart, what-if slider, reasons', async () => {
    await route('forecast');
    await page.waitForSelector('svg.chart');
    await page.locator('input[type=range]').fill('1.4');
    await page.getByText('×1.40').waitFor();
    await btn('Why?').first().click();
    await page.locator('ul.reasons').first().waitFor();
  });
  await step('Forecast: approve recommendation posts open shifts', async () => {
    await btn('Approve', { exact: true }).first().click();
    await page.locator('.toast').filter({ hasText: /open shifts posted|approved/ }).first().waitFor();
  });
  await step('Forecast: add demand event', async () => {
    await page.getByPlaceholder('Event (e.g. heat wave)').fill('E2E heat wave');
    await btn('Add', { exact: true }).click();
    await page.getByText('E2E heat wave').waitFor();
  });

  // ───────── Time & attendance ─────────
  await step('Time: supervisor bulk approve', async () => {
    await route('time');
    await btn(/Approve all clean/).click();
    await toast('supervisor');
  });
  await step('Time: expand daily detail & edit punch (audited)', async () => {
    await page.locator('table.tbl tbody tr button.link').first().click();
    await page.locator('.daily').waitFor();
    await page.locator('.daily button.link', { hasText: 'edit' }).first().click();
    await modal().getByPlaceholder(/Forgot to clock out/).fill('E2E correction');
    await modal().getByRole('button', { name: 'Save' }).click();
    await toast('Punch updated');
  });
  await step('Time: biweekly view', async () => {
    await page.locator('.toolbar select').first().selectOption('biweekly');
    await page.waitForTimeout(200);
    await page.locator('.toolbar select').first().selectOption('weekly');
  });
  await step('Time: exceptions tab + resolve', async () => {
    await tab('Exceptions').click();
    await page.locator('table.tbl').waitFor();
    const fix = page.locator('table.tbl button.btn').first();
    if (await fix.count()) { await fix.click(); await page.locator('.toast').first().waitFor(); }
  });
  await step('Time: kiosk badge clock-in and clock-out', async () => {
    await tab(/Time clock/).click();
    const badge = (await state()).employees.find((e) => e.id === 'e-maria').badge;
    await page.getByPlaceholder('B4107').fill(badge);
    await page.locator('.btn.big').click();
    await toast('Maria Santos clocked');
    await page.getByPlaceholder('B4107').fill(badge);
    await page.locator('.btn.big').click();
    await toast('Maria Santos clocked');
  });
  await step('Time: mobile GPS outside geofence gets flagged', async () => {
    await page.locator('.method', { hasText: 'Mobile GPS' }).click();
    const st0 = await state();
    const free = st0.employees.find((e) => e.assignments.length && e.status === 'Active' && e.entityId === 'e-health' && !st0.punches.some((p) => p.employeeId === e.id && !p.out) && e.id !== 'e-priya');
    await page.locator('label.field', { hasText: 'Employee' }).locator('select').selectOption(free.id);
    await page.locator('input[type=range]').fill('450');
    await page.locator('.btn.big').click();
    await toast(free.name + ' clocked in');
    await page.waitForTimeout(300);
    const p = (await state()).punches.filter((x) => x.employeeId === free.id && !x.out).pop();
    assert(p && p.flags.some((f) => f.includes('geofence')), 'no geofence flag');
  });
  await step('Time: web clock IP not in allow-list flagged', async () => {
    await page.locator('.method', { hasText: 'Web clock' }).click();
    await page.locator('label.field', { hasText: 'Employee' }).locator('select').selectOption('e-priya');
    await page.locator('label.field', { hasText: 'Client IP' }).locator('input').fill('8.8.8.8');
    await page.locator('.btn.big').click();
    await toast('Priya Raman clocked in');
    await page.waitForTimeout(300);
    const p = (await state()).punches.filter((x) => x.employeeId === 'e-priya' && !x.out).pop();
    assert(p && p.flags.some((f) => f.includes('allow-list')), 'no IP flag');
  });
  await step('Time: unknown badge rejected', async () => {
    await page.locator('.method', { hasText: 'Kiosk PIN' }).click();
    await page.getByPlaceholder('••••').fill('0000x');
    await page.locator('.btn.big').click();
    await toast('not recognised');
  });

  // ───────── Payroll persona: approvals & export ─────────
  await persona('u-pay');
  await step('Payroll: payroll-approve and lock timesheets', async () => {
    await route('time');
    await btn('Payroll approve all').click();
    await toast('payroll');
    await btn('Lock approved').click();
    await toast('lock');
  });
  await step('Payroll: page renders & locked count', async () => {
    await route('payroll');
    await page.locator('.kpi', { hasText: 'Timesheets locked' }).waitFor();
  });
  for (const [target, re] of [['ADP Workforce Now', /^ADP_EPI_.*\.csv$/], ['UKG Pro', /^UKG_Import_.*\.csv$/], ['Tyler Munis', /^MUNIS_TIME_.*\.txt$/], ['Paychex Flex', /^Paychex_.*\.csv$/], ['GL journal (CSV)', /^GL_Journal_.*\.csv$/]]) {
    await step(`Payroll: export ${target}`, async () => {
      await page.locator('.card-actions select').selectOption(target);
      await expectDownload(() => btn(/Export file/).click(), re);
    });
  }
  await step('Payroll: export logged + webhook delivered', async () => {
    await page.waitForTimeout(300);
    const st = await state();
    assert(st.audit.some((a) => a.action.startsWith('Payroll export')), 'no audit');
    assert(st.integrations.find((i) => i.method === 'Webhook').log.some((l) => l.msg.includes('payroll.exported')), 'no webhook');
  });

  // ───────── Leave ─────────
  await persona('u-nm');
  await step('Leave: approve pending request (shifts released)', async () => {
    await route('leave');
    await btn('Approve', { exact: true }).first().click();
    await toast('Leave approved');
  });
  await step('Leave: create request with staffing impact', async () => {
    await btn('+ Leave request').click();
    await modal().locator('.impact').waitFor();
    await modal().getByRole('button', { name: 'Submit' }).click();
    await toast('submitted');
  });
  await step('Leave: deny pending request', async () => {
    await btn('Deny').first().click();
    await toast('Leave denied');
  });
  await step('Leave: run accruals & adjust balance', async () => {
    await tab('Balances & accruals').click();
    const before = (await state()).employees.find((e) => e.id === 'e-maria').balances.Vacation;
    await btn('Run pay-period accruals').click();
    await toast('accruals posted');
    await page.waitForTimeout(300);
    assert((await state()).employees.find((e) => e.id === 'e-maria').balances.Vacation > before, 'no accrual');
  });
  await step('Leave: team calendar', async () => {
    await tab('Team calendar').click();
    await page.locator('table.cal').waitFor();
  });

  // ───────── Approvals ─────────
  await step('Approvals: supervisor approves step', async () => {
    await route('approvals');
    const n = await btn('Approve', { exact: true }).count();
    assert(n > 0, 'nothing waiting on supervisor');
    await btn('Approve', { exact: true }).first().click();
    await toast('Approved');
  });
  await persona('u-admin');
  await step('Approvals: admin completes all pending (multi-step)', async () => {
    await route('approvals');
    for (let i = 0; i < 15; i++) {
      const b = btn('Approve', { exact: true });
      if (!(await b.count())) break;
      await b.first().click();
      await page.waitForTimeout(250);
    }
    await tab('Completed').click();
    assert(await page.locator('.cards-list .card').count() > 0, 'no completed approvals');
    const st = await state();
    assert(st.approvals.every((a) => a.status !== 'pending'), 'still pending');
  });

  // ───────── People ─────────
  await step('People: edit profile & save', async () => {
    await route('people');
    await page.getByPlaceholder(/Search name/).fill('Maria');
    await page.locator('tr.clickable').first().click();
    await modal().locator('label.field', { hasText: 'Phone' }).locator('input').fill('(555) 999-0000');
    await modal().getByRole('button', { name: 'Save' }).click();
    await toast('Saved');
  });
  await step('People: renew expired credential clears hard stop', async () => {
    await page.getByPlaceholder(/Search name/).fill('Kevin');
    await page.locator('tr.clickable').first().click();
    await tab('Credentials & fitness').click();
    await modal().getByRole('button', { name: /Record renewal/ }).nth(1).click();
    await modal().getByRole('button', { name: 'Save' }).click();
    await toast('Saved');
    await page.waitForTimeout(300);
    const k = (await state()).employees.find((e) => e.id === 'e-kevin');
    assert(k.credentials.every((c) => c.expires > new Date().toISOString().slice(0, 10)), 'still expired');
  });
  await step('People: transfer employee', async () => {
    await page.getByPlaceholder(/Search name/).fill('Marcus');
    await page.locator('tr.clickable').first().click();
    await tab('Jobs & pay').click();
    await modal().locator('.card select').selectOption('p-pa');
    await modal().getByPlaceholder('Rate').fill('19');
    await btn(/Transfer \(make primary\)/).click();
    await toast('Transfer recorded');
  });
  await step('People: new hire with onboarding checklist', async () => {
    await page.getByPlaceholder(/Search name/).fill('');
    await btn('+ New hire').click();
    await modal().locator('label.field', { hasText: 'Full name' }).locator('input').fill('E2E Tester');
    await modal().getByRole('button', { name: 'Create' }).click();
    await toast('onboarding checklist');
  });
  await step('People: org hierarchy expands position', async () => {
    await tab('Org hierarchy').click();
    await page.locator('.org-node.pos').first().click();
    await page.locator('.org-people').first().waitFor();
  });
  await step('People: credential matrix reminders', async () => {
    await tab('Credentials').click();
    await page.locator('table.matrix').waitFor();
    await btn('Send renewal reminders').click();
    await toast('reminders sent');
  });
  await step('People: complete onboarding → Active', async () => {
    await tab(/Onboarding/).click();
    const card = page.locator('.card', { hasText: 'Ava Thompson' });
    const boxes = card.locator('input[type=checkbox]');
    const n = await boxes.count();
    for (let i = 0; i < n; i++) if (!(await boxes.nth(i).isChecked())) { await boxes.nth(i).check(); await page.waitForTimeout(120); }
    await card.getByRole('button', { name: 'Activate' }).click();
    await toast('now Active');
  });

  // ───────── Labor cost ─────────
  await step('Labor cost: KPIs, grants, OT calculator', async () => {
    await route('laborCost');
    assert(await page.locator('.kpi').count() === 5, 'kpis');
    await page.getByText('Grant allocations').first().waitFor();
    await page.locator('label.field', { hasText: 'Mon' }).locator('input').fill('18');
    await page.waitForTimeout(150);
    const dt = await page.locator('.calc-out .red b').textContent();
    assert(parseFloat(dt) > 0, `DT ${dt}`);
  });

  // ───────── Analytics ─────────
  await step('Analytics: build report, drill down', async () => {
    await route('analytics');
    await page.locator('label.field', { hasText: 'Measure' }).locator('select').selectOption('scheduledHours');
    await page.locator('label.field', { hasText: 'Group by' }).locator('select').selectOption('department');
    await page.locator('label.field', { hasText: 'Range' }).locator('select').selectOption('thisWeek');
    await page.locator('.hbar').first().click();
    await page.locator('.crumbs').waitFor();
  });
  await step('Analytics: CSV / Excel / Power BI / Tableau exports', async () => {
    await expectDownload(() => btn('CSV', { exact: true }).click(), /\.csv$/);
    await expectDownload(() => btn('Excel', { exact: true }).click(), /\.xls$/);
    await expectDownload(() => btn('Power BI').click(), /powerbi\.csv$/);
    await expectDownload(() => btn('Tableau').click(), /tableau\.csv$/);
  });
  await step('Analytics: PDF opens print view', async () => {
    const [pop] = await Promise.all([page.waitForEvent('popup'), btn('PDF', { exact: true }).click()]);
    await pop.waitForLoadState();
    assert((await pop.content()).includes('<table'), 'no table');
    await pop.close();
  });
  await step('Analytics: save report & scheduled send', async () => {
    await page.locator('.list-item').first().click();
    await btn('Save', { exact: true }).first().click();
    await toast('Report saved');
    await btn('Send now').click();
    await toast('emailed');
  });

  // ───────── Notifications ─────────
  await step('Notifications: inbox, log, compose, ics, templates', async () => {
    await route('notifications');
    await btn('Mark all read').click();
    await tab('Delivery log').click();
    assert(await page.locator('table.tbl tbody tr').count() > 3, 'empty log');
    await tab('Compose').click();
    await page.locator('label.field', { hasText: 'Subject' }).locator('input').fill('E2E notice');
    await page.locator('label.field', { hasText: 'Message' }).locator('textarea').fill('Hello team');
    await btn('Send', { exact: true }).click();
    await toast('Sent to');
    await tab('Calendar sync').click();
    await expectDownload(() => page.getByRole('button', { name: /download/ }).first().click(), /\.ics$/);
    await tab(/Templates/).click();
    assert(await page.locator('table.tbl tbody tr').count() === 11, 'templates');
  });

  // ───────── Rules & config ─────────
  await step('Rules: edit sandbox rule → diff badge', async () => {
    await route('rules');
    await page.locator('table.rules input[type=number]').first().fill('9');
    await page.locator('.badge', { hasText: /1 sandbox change/ }).waitFor();
  });
  await step('Rules: pay rule, workflow step, custom field edits', async () => {
    await tab('Overtime & pay').click();
    await page.locator('label.field', { hasText: 'Weekly OT after' }).locator('input').fill('42');
    await tab('Approval workflows').click();
    await btn('+ step').first().click();
    await tab('Forms & fields').click();
    await page.getByPlaceholder('Label', { exact: true }).fill('E2E field');
    await btn('Add field').click();
    await page.getByText('E2E field').waitFor();
  });
  await step('Rules: tester compares sandbox vs production', async () => {
    await tab('Rule tester').click();
    await page.getByText(/Production \(v2\)/).waitFor();
    await page.getByText('Sandbox', { exact: true }).waitFor();
  });
  await step('Rules: sandbox mode banner on/off', async () => {
    await btn(/Test in sandbox mode/).click();
    await page.locator('.sandbox-banner').waitFor();
    await page.locator('.sandbox-banner button').click();
    await page.locator('.sandbox-banner').waitFor({ state: 'detached' });
  });
  await step('Rules: release with effective date + rollback', async () => {
    await btn('Release…').click();
    await modal().getByPlaceholder(/MOU 2027/).fill('E2E release');
    await modal().getByRole('button', { name: 'Release' }).click();
    await toast('Configuration released');
    await tab(/Releases/).click();
    await page.locator('.badge', { hasText: 'scheduled' }).waitFor();
    await btn('Roll back to this').first().click();
    await page.waitForTimeout(300);
    assert((await state()).releases.length === 4, 'rollback release missing');
  });

  // ───────── Administration ─────────
  await step('Admin: edit department & provision tenant', async () => {
    await route('admin');
    await btn('Edit', { exact: true }).first().click();
    await modal().locator('label.field', { hasText: 'Weekly budget' }).locator('input').fill('31000');
    await modal().getByRole('button', { name: 'Save' }).click();
    await page.getByPlaceholder('New tenant name').fill('E2E County');
    await btn('Provision').click();
    await toast('Tenant provisioned');
  });
  await step('Admin: RBAC matrix toggle', async () => {
    await tab('Roles & permissions').click();
    const cb = page.locator('table.matrix tbody tr', { hasText: 'payroll.export' }).locator('input').nth(1);
    await cb.check();
    await page.waitForTimeout(200);
    assert((await state()).permissions.supervisor.includes('payroll.export'), 'perm not saved');
    await cb.uncheck();
  });
  await step('Admin: delegate admin access', async () => {
    await tab('Delegated admins').click();
    const sels = page.locator('.card .row select');
    await sels.nth(0).selectOption('e-grace');
    await btn('Grant').click();
    await toast('Access granted');
  });
  await step('Admin: security toggles', async () => {
    await tab('Security & SSO').click();
    await page.getByText('Enforce SSO (disable password login)').click();
    await page.getByRole('button', { name: 'rotate' }).click();
    await page.waitForTimeout(200);
    assert((await state()).security.sso.enforce === true, 'sso enforce');
  });
  await step('Admin: integrations test / sync / configure', async () => {
    await tab('Integrations').click();
    await btn('Test', { exact: true }).first().click();
    await toast('Connection test');
    await btn('Sync now').first().click();
    await toast('synced');
    await btn('Configure').nth(1).click();
    await modal().getByRole('button', { name: 'Save & connect' }).click();
    await toast('Saved and connected');
  });
  await step('Admin: webhook + API key', async () => {
    await tab('API & webhooks').click();
    await page.getByPlaceholder('https://…').fill('https://example.org/hook');
    await btn('Add', { exact: true }).click();
    await page.getByText('https://example.org/hook').waitFor();
    await page.getByPlaceholder('Key name').fill('E2E key');
    await btn('Generate').click();
    await toast('Key created');
  });
  await step('Admin: bulk import + exports', async () => {
    await tab('Bulk import / export').click();
    await btn(/Import 2 valid rows/).click();
    await toast('2 employees imported');
    await expectDownload(() => btn('Employees CSV').click(), /employees\.csv/);
    await expectDownload(() => btn('Full tenant JSON').click(), /\.json$/);
  });
  await step('Admin: localization switches UI to Spanish and back', async () => {
    await tab('Localization').click();
    await page.locator('label.field', { hasText: 'Default language' }).locator('select').selectOption('es');
    await page.locator('.pillnav a', { hasText: 'Horario' }).waitFor();
    await page.locator('label.field', { hasText: 'Date format' }).locator('select').selectOption('DD/MM/YYYY');
    await page.locator('label.field', { hasText: 'Default language' }).locator('select').selectOption('en');
    await page.locator('.pillnav a', { hasText: 'Schedule' }).waitFor();
  });
  await step('Admin: audit log search + export', async () => {
    await tab('Audit log').click();
    await page.getByPlaceholder('Search…').fill('override');
    assert(await page.locator('table.tbl tbody tr').count() > 0, 'no audit hits');
    await expectDownload(() => btn('Export CSV').click(), /audit-log\.csv/);
  });

  // ───────── Employee self-service app ─────────
  await persona('e-maria');
  await step('Employee: mobile home renders', async () => {
    await page.locator('.phone').waitFor();
    await page.locator('.greet').waitFor();
  });
  await step('Employee: bid on open shift', async () => {
    await page.locator('.portal-nav button', { hasText: 'Pick up' }).click();
    const b = page.locator('.portal-body button', { hasText: /^Bid$/ }).first();
    if (await b.count()) { await b.click(); await toast('Bid placed'); }
    else assert(await page.getByText(/No open shifts match/).count(), 'no bid button and no empty state');
  });
  await step('Employee: request swap + .ics export', async () => {
    await page.locator('.portal-nav button', { hasText: 'My schedule' }).click();
    await expectDownload(() => btn(/Add to calendar/).click(), /\.ics$/);
    await page.locator('.portal-body button', { hasText: 'Request swap' }).first().click();
    await modal().locator('select').selectOption({ index: 1 });
    const send = modal().getByRole('button', { name: 'Send request' });
    if (await send.isEnabled()) { await send.click(); await toast('Swap request sent'); }
    else { await modal().locator('select').selectOption({ index: 2 }); await send.click(); await toast('Swap request sent'); }
  });
  await step('Employee: call in sick', async () => {
    await page.locator('.portal-body button', { hasText: 'Call in sick' }).first().click();
    await toast('Sick call recorded');
  });
  await step('Employee: mobile clock in/out', async () => {
    await page.locator('.portal-nav button', { hasText: 'Clock' }).click();
    const before = (await state()).punches.length;
    await page.locator('.btn.big').click();
    await page.locator('.toast').filter({ hasText: /Clocked (in|out)/ }).first().waitFor();
    await page.waitForTimeout(3900);
    await page.locator('.btn.big').click();
    await page.locator('.toast').filter({ hasText: /Clocked (in|out)/ }).first().waitFor();
    await page.waitForTimeout(300);
    if ((await state()).punches.length < before + 1) throw new Error('no new punch');
  });
  await step('Employee: request leave', async () => {
    await page.locator('.portal-nav button', { hasText: 'My leave' }).click();
    await btn('Request leave').click();
    await modal().getByRole('button', { name: 'Submit' }).click();
    await toast('submitted');
  });
  await step('Employee: upload credential renewal + fitness + language', async () => {
    await page.locator('.portal-nav button', { hasText: 'My profile' }).click();
    await page.locator('input[type=file]').first().setInputFiles({ name: 'bls.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await toast('renewal uploaded');
    await btn('I am fit for duty').click();
    await toast('Declaration recorded');
    await page.locator('label.field', { hasText: 'Language' }).locator('select').selectOption('es');
    await page.locator('.portal-nav', { hasText: 'Mi horario' }).waitFor();
    await page.locator('label.field', { hasText: 'Idioma' }).locator('select').selectOption('en');
  });
  await step('Employee: web portal mode toggle', async () => {
    await page.getByText('Mobile app preview').click();
    await page.locator('.portal-web').waitFor();
  });
  await step('Employee: Spanish-speaking user sees Spanish UI', async () => {
    await persona('e-rosa');
    await page.locator('.greet', { hasText: /Buen/ }).waitFor();
  });
  await step('Employee: EMS fitness declaration required at clock-in', async () => {
    const st1 = await state();
    const ems = st1.employees.find((e) => e.assignments.some((a) => a.positionId === 'p-pm' || a.positionId === 'p-emt') && e.role === 'employee' && !st1.punches.some((p) => p.employeeId === e.id && !p.out));
    await persona(ems.id);
    await page.locator('.portal-nav button', { hasText: 'Clock' }).click();
    await page.getByText('I am fit for duty').first().waitFor();
  });

  // ───────── Manager sees employee actions ─────────
  await persona('u-nm');
  await step('Cross-role: employee swap & leave appear in manager approvals', async () => {
    await route('approvals');
    await page.locator('.card', { hasText: 'Maria Santos' }).first().waitFor();
  });
  await step('Cross-role: notifications delivered to manager', async () => {
    const st = await state();
    assert(st.notifications.some((n) => n.to === 'u-nm'), 'manager has no notifications');
  });

  // ───────── Persistence & reset ─────────
  await step('Persistence: state survives reload', async () => {
    await page.waitForTimeout(400);
    await page.reload();
    await page.waitForSelector('.topbar');
    assert((await state()).employees.some((e) => e.name === 'E2E Tester'), 'lost on reload');
  });
  await step('Reset demo data restores seed', async () => {
    await btn('Reset demo data').click();
    await page.waitForTimeout(500);
    assert(!(await state()).employees.some((e) => e.name === 'E2E Tester'), 'not reset');
  });

  await browser.close();
  const fails = results.filter((r) => r[0] === 'FAIL');
  for (const r of results) console.log(r.join(' | '));
  console.log(`\n${results.length - fails.length}/${results.length} passed`);
  if (fails.length) process.exitCode = 1;
  console.log(`\nConsole errors (${consoleErrors.size}):`);
  for (const e of consoleErrors) console.log(' -', e);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });

