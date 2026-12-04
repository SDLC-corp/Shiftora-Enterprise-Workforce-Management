// Captures the curated screenshot set used in README.md
const { chromium } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const OUT = path.join(__dirname, '..', 'docs', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const b = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true });
  const page = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5 });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(process.env.BASE_URL || 'http://localhost:5173/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForTimeout(900);
  const persona = async (id) => { await page.selectOption('.persona select', id); await page.waitForTimeout(400); };
  const go = async (r) => { await page.evaluate((x) => { location.hash = '#/' + x; }, r); await page.waitForTimeout(700); };
  const shot = async (name, opts = {}) => { await page.mouse.move(0, 0); await page.screenshot({ path: path.join(OUT, `${name}.png`), ...opts }); console.log('saved', name); };
  const tab = (n) => page.getByRole('tab', { name: n }).click();

  await persona('u-nm');
  await go('dashboard');
  await shot('01-dashboard', { fullPage: true });
  await page.locator('.token', { hasText: '/overtime' }).click();
  await page.locator('.fcol').nth(2).hover();
  await page.waitForTimeout(300);
  await page.locator('.pipeline-card').screenshot({ path: path.join(OUT, '02-ask-shiftora.png') });

  await go('schedule');
  await shot('03-schedule');
  await page.locator('.shift-chip.block').first().click();
  await page.waitForTimeout(400);
  await shot('04-shift-editor-hard-stop');
  await page.keyboard.press('Escape');

  await go('openShifts');
  await shot('05-open-shifts');
  await go('forecast');
  await page.locator('input[type=range]').fill('1.25');
  await shot('06-forecast', { fullPage: true });
  await go('time');
  await shot('07-timesheets');
  await tab(/Time clock/);
  await page.locator('.method', { hasText: 'Mobile GPS' }).click();
  await shot('08-time-clock');
  await go('leave');
  await shot('09-leave');
  await go('laborCost');
  await shot('10-labor-cost', { fullPage: true });

  await persona('u-admin');
  await go('approvals');
  await tab('All pending');
  await shot('11-approvals');
  await go('people');
  await shot('12-people');
  await tab('Org hierarchy');
  await page.locator('.org-node.pos').first().click();
  await shot('13-org-hierarchy');
  await go('analytics');
  await shot('14-analytics');
  await go('rules');
  await shot('15-rules');
  await tab('Approval workflows');
  await shot('16-workflows');
  await go('admin');
  await tab('Integrations');
  await shot('17-integrations');
  await tab('Roles & permissions');
  await shot('18-rbac');

  await persona('u-pay');
  await go('payroll');
  await shot('19-payroll');

  await persona('e-maria');
  await shot('20-employee-mobile');
  await page.locator('.portal-nav button', { hasText: 'Pick up' }).click();
  await page.waitForTimeout(300);
  await shot('21-employee-pickup');
  await persona('e-rosa');
  await shot('22-employee-spanish');

  console.log('errors:', errs);
  await b.close();
})();
