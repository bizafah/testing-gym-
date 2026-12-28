// Offline browser integration. Chromium runs the shipped UI and Supabase JS client.
// Simulate email sign-in and forward RPC requests to PostgreSQL in PGlite.
// All URLs are intercepted. No email or request goes to the live project.
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gateway } from './gateway.js';
import { readSettings } from './settings.js';
import { home, site, assets } from './pages.js';

const config = {
  gymName: 'Power Studio',
  supabaseUrl: 'https://firstexampleproject1.supabase.co',
  supabaseKey: 'sb_publishable_TEST_PUBLISHABLE_ONLY',
  activate: true,
};
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { PGlite } from '@electric-sql/pglite';
import { initialize, account, call, memberCall } from './verify.mjs';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const sql = new PGlite({ extensions: { pgcrypto } });
const buyer = await initialize(sql);
const users = new Map([[buyer.email, buyer]]);
for (const name of ['coach']) {
  const person = await account(sql, name + '@example.test');
  users.set(person.email, person);
}
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const page = await browser.newPage({ viewport: { width: 1366, height: 840 } });
page.setDefaultTimeout(9000);
const errors = [];
page.on('pageerror', (e) => {
  console.error('page error', e.message, e.stack);
  errors.push(e.message);
});
const responses = [];
const authUser = (p) => ({
  id: p.id,
  email: p.email,
  role: 'authenticated',
  aud: 'authenticated',
  app_metadata: { provider: 'email' },
  user_metadata: {},
});
await page.route('**/*', async (route) => {
  const req = route.request(),
    url = new URL(req.url()),
    path = url.pathname;
  if (url.hostname === 'localhost') {
    if (path === '/api/gym') {
      const request = new Request(req.url(), {
        method: req.method(),
        headers: await req.allHeaders(),
        body: req.postData() ?? undefined,
      });
      const result = await gateway(request, config, async (address, options) => {
        if (address === config.supabaseUrl + '/rest/v1/rpc/repflow_member_api') {
          const params = JSON.parse(options.body);
          assert.equal(options.headers.Authorization, undefined);
          try {
            const result = await memberCall(
              sql,
              params.action,
              params.payload,
              params.expected_revision,
              params.session_token,
            );
            if (!result.code) responses.push(params.action);
            if (result.role === 'member') member.state = result;
            return Response.json(result);
          } catch (error) {
            console.error(error.message);
            return Response.json({ message: error.message, code: error.code }, { status: 400 });
          }
        }
        assert.equal(address, config.supabaseUrl + '/rest/v1/rpc/repflow_api');
        assert.equal(options.headers.apikey, config.supabaseKey);
        const current = [...users.values()].find((u) => 'Bearer ' + u.id === options.headers.Authorization);
        assert.ok(current);
        const params = JSON.parse(options.body);
        try {
          const data = await call(sql, current, params.action, params.payload, params.expected_revision);
          responses.push(params.action);
          return Response.json(data);
        } catch (e) {
          errors.push(e.message);
          console.error('Database error', e.message);
          return Response.json({ message: e.message, code: e.code }, { status: 400 });
        }
      });
      return route.fulfill({
        status: result.status,
        headers: Object.fromEntries(result.headers),
        body: await result.text(),
      });
    }
    if (path === '/')
      return route.fulfill({ contentType: 'text/html', body: await home(readSettings(config)) });
    if (!config.activate) return route.fulfill({ status: 404 });
    const file = path === '/' ? 'index.html' : path.slice(1);
    if (!assets.includes(file)) return route.fulfill({ status: 404 });
    return route.fulfill({
      body: await readFile(join(site, file)),
      contentType: file.endsWith('html') ? 'text/html' : file.endsWith('js') ? 'text/javascript' : 'text/css',
    });
  }
  assert.equal(url.hostname, 'firstexampleproject1.supabase.co');
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': '*',
  };
  if (req.method() === 'OPTIONS') return route.fulfill({ headers, status: 200 });
  const params = req.postDataJSON() || {};
  const send = (json, status = 200) => route.fulfill({ headers, status, json });
  const current = [...users.values()].find((u) => req.headers().authorization === 'Bearer ' + u.id);
  if (path === '/auth/v1/token') {
    const p = users.get(params.email);
    return send({
      access_token: p.id,
      token_type: 'bearer',
      expires_in: 3600,
      refresh_token: 'local',
      user: authUser(p),
    });
  }
  if (path === '/auth/v1/signup') return send(authUser(users.get(params.email)));
  if (path === '/auth/v1/user') return send(authUser(current));
  if (path === '/auth/v1/logout' || path === '/auth/v1/recover') return send({});
  errors.push('Unexpected HTTP ' + path);
  return route.abort();
});
const see = (locator) => page.locator(locator).first().waitFor({ state: 'visible' });
const click = (selector) => page.locator(selector).first().click();
const action = (name) => click('[data-do="' + name + '"]');
const go = async (name) => {
  await click('.navbtn[data-do="go:' + name + '"]');
  await see('.navbtn.selected[data-do="go:' + name + '"]');
};
async function form(values, which = '#editor') {
  for (const [name, value] of Object.entries(values)) {
    const el = page.locator(which + ' [name="' + name + '"]');
    if (typeof value === 'boolean') await el.setChecked(value);
    else if (await el.evaluate((e) => e.tagName === 'SELECT')) await el.selectOption(String(value));
    else await el.fill(String(value));
  }
  await click(which + ' [type=submit]');
  if (which === '#editor') await page.locator('#editor').waitFor({ state: 'detached' });
}
const login = async (name) => {
  await see('#authForm input[name=email]');
  await form({ email: name + '@example.test', password: 'testOnly2345' }, '#authForm');
};
const logout = async () => {
  await action('account');
  await action('signout');
  await see('#authForm [name=email]');
};
const screenshot = async (name) => {
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' });
};
const owner = users.get('owner@example.test');
const member = {};
async function getId() {
  await see('#issuedId');
  const value = await page.locator('#issuedId').inputValue();
  assert.match(value, /^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
  await action('close');
  return value;
}
async function memberLogin(memberId, password = '0000') {
  await click('[data-account=member]');
  assert.equal(await page.locator('#authForm input[name=email]').count(), 0);
  await screenshot('member-sign-in');
  await page.setViewportSize({ width: 375, height: 760 });
  await screenshot('member-mobile');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.setViewportSize({ width: 1366, height: 840 });
  await form({ memberId, password }, '#authForm');
  await see('main h1');
}

try {
  await page.goto('http://localhost:8000/');
  await see('#authForm [name=email]');
  await screenshot('signin');
  await page.setViewportSize({ width: 375, height: 760 });
  await screenshot('mobile');
  await page.setViewportSize({ width: 1366, height: 840 });
  assert.match(await page.locator('body').innerText(), /Power Studio/);
  await click('[data-account=signup]');
  await login('coach');
  await see('[data-account=signup]');
  await click('[data-account=forgot]');
  await form({ email: 'owner@example.test' }, '#authForm');
  await see('[data-account=signup]');
  await login('owner');
  await click('[data-account=createGym]');
  assert.equal(await page.locator('#authForm [name=name]').inputValue(), config.gymName);
  assert.equal(await page.locator('#authForm [name=name]').isEditable(), false);
  await form({ owner: 'Alex Morgan', timezone: 'UTC', currency: 'PKR' }, '#authForm');
  assert.equal(owner.state.gym.name, config.gymName);
  await see('main h1');
  await screenshot('empty');
  for (const name of [
    'Members',
    'Memberships',
    'Attendance',
    'Classes',
    'Payments',
    'Expenses',
    'Staff',
    'Equipment',
    'Reports',
    'Rewards',
    'Discounts',
    'Announcements',
    'Settings',
    'Dashboard',
  ]) {
    await go(name);
    if (name === 'Reports') await action('tab:Members');
  }
  console.log('PASS signed in, created gym, opened all empty owner screens');
  await action('editMember');
  assert.equal(await page.locator('#editor [name=billing] option').count(), 1);
  const later = new Date(Date.parse(owner.state.today + 'T00:00:00Z') + 10 * 86400000)
    .toISOString()
    .slice(0, 10);
  await form({
    name: 'Early Member',

    phone: '555',
    monthly_fee: 4200,
    first_due: later,
  });
  await see('#issuedId');
  await screenshot('new-member');
  await getId();
  assert.equal(owner.state.members[0].next_due, later);
  assert.equal(owner.state.members[0].plan, null);
  assert.equal(owner.state.payments.length, 0);
  console.log('PASS first member can join before any plans exist, with no charge before the first due date');
  await go('Memberships');
  await action('plan');
  await form({ name: 'Basic', price: 59, description: 'General access' });
  await go('Dashboard');
  await action('editMember');
  await form({ billing: 'plan', name: 'Alice Test', phone: '123456', goal: 'Strength' });
  const aliceId = await getId();
  await go('Members');
  await see('.personlink');
  await go('Memberships');
  await action('plan');
  await form({ name: 'City Plan', price: 75, description: 'Evening access' });
  await go('Members');
  const id = owner.state.members[0].id;
  await action('profile:' + id);
  await action('memberLogin:' + id);
  assert.equal(await getId(), aliceId);
  await action('profile:' + id);
  await action('profile:' + id + ':Payments');
  await action('payment::' + id);
  assert.equal(await page.locator('#editor select[name=member]').inputValue(), String(id));
  await action('close');
  await go('Attendance');
  await action('gymQR');
  await see('#posterCode svg');
  await screenshot('poster');
  if (process.env.SHOTS)
    await page.pdf({ path: process.env.SHOTS + '/poster.pdf', format: 'A4', printBackground: true });
  const wall = await page.locator('#posterCode svg').evaluate((e) => e.outerHTML);
  const gymLink = 'http://localhost:8000/#gym-checkin=' + owner.state.gym.attendanceKey;
  assert.match(gymLink, /[0-9a-f-]{36}$/);
  await action('close');
  await action('checkin');
  await form({ member: id, time: '07:00' });
  await click('[data-do^="checkout:"]');
  await form({ time: '08:00' });
  await go('Payments');
  await click('[data-do^="pay:"]');
  await form({ method: 'Cash' });
  await action('close');
  await go('Payments');
  await action('payment');
  const menu = page.locator('#editor select[name=member]');
  assert.equal(await menu.inputValue(), '');
  assert.equal(await menu.locator('option').count(), 3);
  assert.match(await menu.locator('option').nth(1).innerText(), /Alice Test/);
  assert.ok((await menu.locator('option').nth(1).innerText()).includes(aliceId.slice(-4)));
  await menu.selectOption(String(id));
  await screenshot('record-payment');
  await form({ label: 'Personal training', amount: 20 });
  assert.equal(owner.state.payments[0].member, id);
  console.log('PASS Record payment dropdown lists both members in order and saves the selected member');
  await click('[data-do^="receipt:"]');
  await click('[data-do^="refund:"]');
  await form({});
  await go('Expenses');
  await action('expense');
  await form({ name: 'Water', amount: 50 });
  await go('Equipment');
  await action('machine');
  await form({ name: 'Bike' });
  await click('[data-do^="service:"]');
  await form({ note: 'Maintenance' });
  await go('Staff');
  await action('editStaff');
  await form({ name: 'Taylor Coach', email: 'coach@example.test', phone: '12345' });
  await click('[data-do^="invite:staff:"]');
  await form({});
  const coachInvite = await page.locator('#inviteToken').inputValue();
  await action('close');
  await go('Classes');
  await action('editClass');
  await form({ title: 'Yoga', date: '2099-01-01' });
  await go('Rewards');
  await action('tab:Loyalty');
  await action('givePoints');
  await form({ member: id, value: 300 });
  await action('tab:Challenges');
  await action('newChallenge');
  await form({ name: 'Gym challenge' });
  await go('Discounts');
  await action('coupon');
  await form({ code: 'SAVE', value: 10 });
  await go('Announcements');
  await action('compose');
  await form({ title: 'Closed Sunday', body: 'See you Monday.' });
  await go('Settings');
  await action('settingsForm:gym');
  await form({ phone: '555', address: 'West Ave' });
  await action('password');
  await form({ old: 'testOnly2345', next: 'testOnly3456', confirm: 'testOnly3456' });
  await page.reload();
  await see('main h1');
  await screenshot('owner');
  assert.equal(owner.state.members[0].name, 'Alice Test');
  assert.equal(owner.state.payments[0].status, 'Refunded');
  assert.equal(owner.state.payments[1].status, 'Paid');
  await action('alerts');
  await see('#dialog[open] h3');
  await action('close');
  await go('Reports');
  for (const tab of ['Financials', 'Members', 'Expenses', 'Attendance', 'Rewards'])
    await action('tab:' + tab);
  console.log('PASS owner forms and reload persistence');
  await logout();
  await memberLogin(aliceId.toLowerCase());
  assert.ok((await page.context().cookies()).some((c) => c.name.startsWith('repflow_') && c.httpOnly));
  assert.equal(await page.locator('.starterNotice').count(), 1);
  await page.reload();
  await see('main h1');
  await go('My profile');
  await action('password');
  await form({ old: '0000', next: 'my-private-55', confirm: 'my-private-55' });
  assert.equal(await page.locator('.starterNotice').count(), 0);
  await logout();
  await click('[data-account=member]');
  await form({ memberId: aliceId, password: '0000' }, '#authForm');
  await see('#authStatus.error');
  await form({ memberId: aliceId, password: 'my-private-55' }, '#authForm');
  await see('main h1');
  console.log(
    'PASS no email or Supabase member account, ID shown again, login, reload, change, logout and starter password rejected',
  );
  await screenshot('member');
  assert.equal(await page.locator('[data-do="qr"]').count(), 0);
  await action('calendarDay:' + owner.state.today);
  await action('close');
  await go('My profile');
  await click('[data-do^="editMember:"]');
  await form({ goal: 'Steps' });
  await go('My progress');
  await click('[data-do^="logProgress:"]');
  await form({ weight: 145, squat: 180 });
  await go('Classes');
  await click('.classTile');
  await click('[data-do$=":Pending"]');
  await see('[data-do$=":Cancelled"]');
  await action('close');
  await go('My rewards');
  await action('tab:Challenges');
  await click('[data-do^="join:"]');
  await see('#dialog[open]');
  await action('close');
  await go('Discounts');
  await click('[data-do^="redeem:"]');
  await form({});
  await click('[data-do^="applyCoupon:"]');
  await form({});
  await go('Notifications');
  await action('readAll');
  await page.waitForFunction(() => !document.body.classList.contains('saving'));
  await go('Payments');
  await go('Attendance');
  await go('My membership');
  assert.equal(member.state.requests[0].amount, 53.1);
  console.log('PASS member ID, QR, profile, progress, booking, challenge, redemption and renewal request');
  await logout();
  await login('owner');
  await go('Memberships');
  await click('[data-do^="review:"][data-do$=":Approved"]');
  await form({});
  assert.equal(owner.state.payments[0].amount, 53.1);
  await logout();
  await login('coach');
  await click('[data-account=accept]');
  await form({ token: coachInvite }, '#authForm');
  await see('main h1');
  assert.equal(await page.locator('.navbtn[data-do="go:Payments"]').count(), 0);
  await go('Classes');
  await click('.classTile');
  await click('[data-do$=":Approved"]');
  await see('#dialog[open] [data-do$=":Cancelled"]');
  await action('close');
  await go('Attendance');
  await action('gymQR');
  assert.equal(await page.locator('#posterCode svg').evaluate((e) => e.outerHTML), wall);
  await action('close');
  await action('checkin');
  await form({ member: id, time: '09:00' });
  await click('[data-do^="checkout:"]');
  await form({ time: '10:00' });
  await logout();
  console.log('PASS owner review and staff invitation, navigation and class approval');
  await login('owner');
  await go('Members');
  await action('editMember');
  await page.locator('#editor [name=monthly_fee]').fill('5000');
  await screenshot('monthly-editor');
  await form({ name: 'Paul Smith', phone: '000007', monthly_fee: '5000' });
  const paulId = await getId();
  const paul = owner.state.members[0].id;
  await action('editMember');
  await form({
    name: 'Sam Abbott',

    phone: '000008',
    monthly_fee: '3000',
    fee: 'Cash',
  });
  const samId = await getId();
  const sam = owner.state.members[0].id;
  assert.equal(owner.state.members[0].plan, null);
  assert.equal(owner.state.payments[0].amount, 3000);
  assert.equal(owner.state.payments[1].amount, 5000);
  await go('Memberships');
  await see('[data-do="managePlan:' + paul + '"]');
  await screenshot('monthly-list');
  assert.match(await page.locator('main').innerText(), /PKR 5,000/);
  await action('managePlan:' + sam);
  await form({ monthly_fee: 3500 });
  assert.equal(owner.state.members[0].monthly_fee, 3500);
  assert.equal(owner.state.payments[0].amount, 3000);
  await go('Members');
  await action('editMember:' + sam);
  await form({ monthly_fee: 3600 });
  assert.equal(owner.state.members[0].monthly_fee, 3600);
  await action('profile:' + paul);
  await action('memberLogin:' + paul);
  assert.equal(await getId(), paulId);
  await go('Payments');
  await page.locator('#filter').selectOption('Monthly dues');
  assert.match(await page.locator('main').innerText(), /Paul Smith/);
  await click('[data-do^="pay:"]');
  await form({ method: 'Cash' });
  await action('close');
  await go('Reports');
  await screenshot('monthly-reports');
  await logout();
  // Open a QR link in a new page without an existing member session.
  await page.goto('about:blank');
  await page.goto(gymLink);
  await see('#authForm input[name=memberId]');
  assert.equal(new URL(page.url()).hash, '');
  await form({ memberId: paulId, password: '0000' }, '#authForm');
  await see('#editor');
  await screenshot('confirm');
  await form({});
  await see('.scanSuccess');
  assert.equal(member.state.visits.length, 1);
  assert.equal(member.state.attendanceStatus, 'recorded');
  await action('close');
  await see('.calDay.present[aria-current=date]');
  await click('[data-do^="myCheckout:"]');
  await form({});
  assert.ok(member.state.visits[0].end);
  await page.goto('about:blank');
  await page.goto(gymLink);
  await see('#editor');
  await form({});
  await see('.scanSuccess');
  assert.equal(member.state.attendanceStatus, 'already');
  assert.equal(member.state.visits.length, 1);
  await action('close');
  console.log('PASS phone camera link, sign-in, self check-out, repeated scan and calendar');
  await go('Dashboard');
  await screenshot('monthly-dashboard');
  await go('My membership');
  assert.match(await page.locator('main').innerText(), /PKR 5,000/);
  assert.doesNotMatch(await page.locator('main').innerText(), /Sam Abbott|NaN|undefined|Invalid Date/);
  assert.equal(await page.locator('[data-do^="requestPlan:"]').count(), 0);
  await go('My rewards');
  await go('Discounts');
  await go('Payments');
  await go('My profile');
  await logout();
  console.log(
    'PASS two personalized monthly fees, changes, collection, reports and private monthly member portal',
  );
  // Seed a previous month and a mix of attended days and rest days.
  await sql.query('update repflow.members set joined=$2::date-50 where id=$1', [sam, owner.state.today]);
  await sql.query(
    `insert into repflow.visits(gym,member,date,start,"end")
    select m.gym,m.id,$2::date-j,time '09:00',time '10:30' from repflow.members m,
    generate_series(1,50) j where m.id=$1 and j%7 in (1,3,4,6)`,
    [sam, owner.state.today],
  );
  await memberLogin(samId);
  const historyCount = member.state.visits.length;
  await go('Attendance');
  await see('.calDay.waiting');
  await action('calendarMonth:-1');
  await see('.calDay.absent');
  await see('.calDay.present');
  await click('.calDay.present');
  await see('#dialog[open] .line');
  await action('close');
  await screenshot('past-month');
  await action('calendarMonth:0');
  await page.evaluate(() =>
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      configurable: true,
      value: async () => {
        throw new DOMException('No', 'NotAllowedError');
      },
    }),
  );
  await action('scanGym');
  await see('.cameraHelp');
  await action('close');
  assert.equal(member.state.visits.length, historyCount);
  console.log('PASS calendar navigation, visit details, red no-visit days, neutral today and denied camera');
  // Feed the poster pixels through a live synthetic camera stream. The shipped decoder reads each frame.
  await page.setViewportSize({ width: 375, height: 780 });
  await page.waitForFunction(() => document.querySelector('aside').getBoundingClientRect().right <= 1);
  await page.evaluate(async (svg) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 720;
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await img.decode();
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, 720, 720);
    ctx.drawImage(img, 50, 50, 620, 620);
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      configurable: true,
      value: async () => {
        window.testStream = canvas.captureStream(10);
        setTimeout(() => ctx.drawImage(img, 50, 50, 620, 620), 120);
        return window.testStream;
      },
    });
  }, wall);
  await action('scanGym');
  await see('#editor');
  assert.equal(await page.evaluate(() => window.testStream.getTracks()[0].readyState), 'ended');
  await form({});
  await see('.scanSuccess');
  assert.equal(member.state.visits[0].member, sam);
  assert.equal(member.state.visits.length, historyCount + 1);
  await action('close');

  await page.waitForFunction(() => document.querySelector('aside').getBoundingClientRect().right <= 1);
  await screenshot('calendar-mobile');
  assert.equal(
    await page.locator('.calDay.present').count(),
    member.state.visits.filter((v) => v.date.slice(0, 7) === member.state.today.slice(0, 7)).length,
  );
  await action('calendarMonth:-1');
  await screenshot('past-month-mobile');
  await action('calendarMonth:0');
  await action('glass');
  await screenshot('dark-mobile');
  await action('glass');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await see('.calDay.present[aria-current=date]');
  await page.setViewportSize({ width: 1366, height: 840 });
  await screenshot('calendar');
  await logout();
  console.log(
    'PASS signed-in member scans the actual poster image through a camera stream and the camera stops',
  );
  await login('owner');
  await see('main h1');
  const saved = owner.state.payments.length;
  await go('Members');
  await action('profile:' + paul);
  await action('memberLogin:' + paul);
  await action('reissueMember:' + paul);
  await form({});
  const replaced = await getId();
  assert.notEqual(replaced, paulId);
  assert.equal(owner.state.payments.length, saved);
  console.log('PASS owner can reissue a lost ID without changing the member or ledger');
  await go('Members');
  await action('editMember');
  await see('#editor');
  config.activate = false;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.getByRole('heading', { name: 'Access paused' }).waitFor();
  await screenshot('paused');
  assert.equal(await page.locator('form').count(), 0);
  assert.equal(await page.locator('script').count(), 0);
  assert.doesNotMatch(await page.locator('body').innerText(), /Alice Test|Paul Smith|Sam Abbott/);
  config.activate = true;
  await page.getByText('Try again').click();
  await see('main h1');
  assert.equal(owner.state.payments.length, saved);
  await go('Members');
  await action('editMember');
  await form({ name: 'Paul Smith', phone: '987654', monthly_fee: '2300', first_due: later });
  const otherPaulId = await getId();
  const otherPaul = owner.state.members[0].id;
  await go('Payments');
  await action('payment');
  const choices = await menu.locator('option').filter({ hasText: 'Paul Smith' }).allTextContents();
  assert.deepEqual(choices, [
    'Paul Smith · Phone ending 0007 · ID ending ' + replaced.slice(-4),
    'Paul Smith · Phone ending 7654 · ID ending ' + otherPaulId.slice(-4),
  ]);
  await menu.selectOption({ label: choices[1] });
  await form({ label: 'Towel rental', amount: '15' });
  const recorded = owner.state.payments[0];
  assert.equal(recorded.member, otherPaul);
  await action('receipt:' + recorded.id);
  await action('payment:' + recorded.id);
  assert.equal(await menu.inputValue(), String(otherPaul));
  await action('close');
  console.log(
    'PASS duplicate names show phone and ID endings. New and corrected payments select the right member.',
  );
  await go('Attendance');
  await action('gymQR');
  await action('rotateGymQR');
  await form({});
  await see('#posterCode svg');
  assert.notEqual(await page.locator('#posterCode svg').evaluate((e) => e.outerHTML), wall);
  await action('close');
  await go('Dashboard');
  config.activate = false;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.getByRole('heading', { name: 'Access paused' }).waitFor();
  console.log('PASS open form and signed-in dashboard both suspended, reactivation kept all records');
  assert.deepEqual(errors, []);
  console.log(responses.length + ' successful RPC requests through the browser, no JavaScript errors.');
} catch (e) {
  console.error(e.message);
  console.error((await page.locator('body').innerText()).slice(-700));
  await screenshot('failure');
  process.exitCode = 1;
} finally {
  await browser.close();
  await sql.close();
}
