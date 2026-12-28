// Offline integration tests. Never connects to a hosted Supabase project.
// From the unzipped project, install @electric-sql/pglite@0.6.4 for this test only.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
export const sql = readFileSync(new URL('./install.sql', import.meta.url), 'utf8');
export const bootstrap = `
 create role anon;
 create role authenticated;
 create schema auth;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
`;
export async function initialize(db, email = 'owner@example.test') {
  await db.exec(bootstrap);
  const owner = await account(db, email);
  await db.exec(sql);
  await db.exec(sql);
  return owner;
}
export async function account(db, email, confirmed = true) {
  const id = randomUUID();
  await db.query('insert into auth.users values($1,$2,case when $3 then now() end)', [id, email, confirmed]);
  return { id, email, state: null };
}
export async function memberCall(db, action, payload = {}, expected = null, token = null) {
  return db.transaction(async (t) => {
    await t.query('set local role anon');
    const response = await t.query('select public.repflow_member_api($1,$2::jsonb,$3,$4) as result', [
      action,
      JSON.stringify(payload),
      expected,
      token,
    ]);
    return response.rows[0].result;
  });
}
export async function call(
  db,
  who,
  action = 'load',
  payload = {},
  expected = who.state?.gym?.revision ?? null,
) {
  if (who.memberPortal || action === 'login') {
    const response = await memberCall(db, action, payload, expected, who.ticket);
    if (response.code) throw Error(response.message);
    if (response.sessionToken) {
      who.memberPortal = true;
      who.ticket = response.sessionToken;
      delete response.sessionToken;
    }
    if (!response.unchanged) who.state = response;
    return response;
  }
  const state = await db.transaction(async (t) => {
    await t.query('set local role authenticated');
    await t.query("select set_config('request.jwt.claim.sub',$1,true)", [who.id]);
    const rows = await t.query('select public.repflow_api($1,$2::jsonb,$3) as result', [
      action,
      JSON.stringify(payload),
      expected,
    ]);
    return rows.rows[0].result;
  });
  if (!state.unchanged) who.state = state;
  return state;
}
export async function verify(db) {
  let passed = 0;
  function ok(description, condition = true) {
    assert.ok(condition, description);
    console.log('PASS', ++passed, description);
  }
  async function deny(label, operation, pattern) {
    await assert.rejects(operation, pattern);
    ok(label);
  }
  const buyer = await initialize(db);
  ok('setup runs twice');
  const users = [buyer, { name: 'Alice' }, { name: 'Bob' }];
  for (const name of ['coach', 'second', 'unconfirmed'])
    users.push(await account(db, name + '@example.test', name !== 'unconfirmed'));
  const [o, a, b, s, z, u] = users;
  const api = (person, action, payload, rev) => call(db, person, action, payload, rev);
  const owner = (...args) => api(o, ...args);
  const sync = (person) => api(person, 'load');
  const alice = (...args) => api(a, ...args);
  const access = async (person, action, payload) => {
    await sync(person);
    return api(person, action, payload);
  };
  await deny(
    'anonymous RPC denied',
    db.transaction(async (t) => {
      await t.query('set local role anon');
      await t.query("select public.repflow_api('load')");
    }),
    /permission denied/,
  );
  await deny(
    'authenticated raw table read denied',
    db.transaction(async (t) => {
      await t.query('set local role authenticated');
      await t.query('select * from repflow.members');
    }),
    /permission denied/,
  );
  await deny(
    'private helpers unavailable',
    db.transaction(async (t) => {
      await t.query('set local role authenticated');
      await t.query('select repflow.check_in(1,1,current_date,localtime)');
    }),
    /permission denied/,
  );
  await deny('unconfirmed account denied', sync(u), /Confirm/);
  ok('configured buyer can set up a gym', (await sync(o)).canSetup === true);
  ok('uninvited users cannot initialize a gym', (await sync(z)).canSetup === false);
  await deny(
    'unrelated signup cannot claim an empty installation',
    api(z, 'createGym', { name: 'Wrong', owner: 'Wrong' }),
    /configured owner/,
  );
  let first = await owner('createGym', {
    name: 'Gym',
    owner: 'Owner',
    timezone: 'Asia/Karachi',
    currency: 'PKR',
  });
  ok('no forced packages', first.plans.length === 0 && first.gym.currency === 'PKR');
  for (const [name, price] of [
    ['Essential', 59],
    ['Plus', 159],
    ['Power plan', 289],
    ['Elite', 539],
  ]) {
    first = await owner('plan', {
      name,
      months: 1,
      price,
      discount: 0,
      description: 'Gym access',
      active: true,
    });
    if (first.plans.length === 1) {
      const sample = first.plans[0];
      first = await owner('plan', { ...sample, active: false });
      ok(
        'gym can retire its last plan',
        first.plans.every((plan) => !plan.active),
      );
      first = await owner('plan', sample);
    }
  }
  const d = first.today,
    p = first.plans[0].id;
  ok(
    'no sample accounts or transactions',
    first.members.length === 0 && first.payments.length === 0 && first.plans.length === 4,
  );
  await owner('plan', {
    name: 'Strong',
    months: 3,
    price: 125,
    discount: 10,
    description: 'Strength',
    active: true,
  });
  await owner('settings', { section: 'gym', name: 'Strong Club', address: 'Main St', phone: '123' });
  await owner('settings', {
    section: 'notifications',
    notifyExpiry: true,
    notifyPay: true,
    notifyRenew: true,
    notifyChallenge: true,
  });
  await owner('settings', { section: 'membership', days: 20 });
  await owner('settings', { section: 'attendance', allowQR: true, grace: 3 });
  await owner('settings', { section: 'account', owner: 'JJ', email: o.email });
  ok('settings and plans persisted', o.state.gym.days === 20 && o.state.plans.length === 5);
  const newMember = (person, ref = '') => ({
    name: person.name,
    phone: '555',
    goal: 'fitness',
    fee: 'Pending',
    plan: p,
    joined: d,
    ref,
  });
  const ma = (await owner('member', newMember(a))).members[0];
  ok(
    'member, fee and history committed together',
    o.state.payments[0].amount === 59 && o.state.changes[0].action === 'Joined',
  );
  await deny(
    'invalid member rolls back referral',
    owner('member', { ...newMember(a, ma.code), name: '' }),
    /check constraint/,
  );
  ok(
    'random member ID without email or Auth user',
    ma.loginId.length === 16 && ma.starter && ma.email === undefined,
  );
  ok('no partial writes after failure', (await sync(o)).referrals.length === 0);
  const mb = (await owner('member', newMember(b, ma.code))).members[0];
  await owner('reviewReferral', { id: o.state.referrals[0].id, status: 'Approved', value: 250, discount: 5 });
  await deny(
    'no duplicate referral reward',
    owner('reviewReferral', { id: o.state.referrals[0].id, status: 'Approved', value: 250, discount: 5 }),
    /already/,
  );
  await owner('plan', { ...o.state.plans[4], name: 'Power' });
  await owner('member', { ...mb, goal: 'Yoga' });
  await owner('membership', { member: mb.id, plan: p, method: 'Pending', mode: 'Extend', extension: 12 });
  ok(
    'edit profile, plan and extend existing membership',
    o.state.members[0].goal === 'Yoga' &&
      o.state.members[0].expires > mb.expires &&
      o.state.plans[4].name === 'Power',
  );
  await owner('membership', { member: mb.id, plan: p, method: 'Pending', mode: 'Deactivate' });
  await deny(
    'inactive member cannot check in',
    owner('checkin', { member: mb.id, time: '12:00' }),
    /active membership/,
  );
  await owner('membership', { member: mb.id, plan: p, method: 'Pending', mode: 'Activate' });
  await owner('membership', { member: mb.id, plan: o.state.plans[4].id, method: 'Cash', mode: 'Assign' });
  ok(
    'plan assignment creates the correct fee',
    o.state.payments[0].amount === 125 && o.state.payments[0].status === 'Paid',
  );
  await owner('newCode', { member: mb.id });
  await owner('referral', { member: mb.id, friend: 'Test friend' });
  await owner('reviewReferral', { id: o.state.referrals[0].id, status: 'Rejected' });
  ok(
    'rejected referral gives no reward',
    o.state.referrals[0].points === 0 && o.state.members[0].code !== mb.code,
  );
  await deny('member invites are disabled', owner('invite', { member: ma.id }), /member ID/);
  ok('independent member IDs', mb.loginId !== ma.loginId);
  await alice('login', { memberId: ma.loginId, password: '0000' });
  ok(
    'only own profile, fees and rewards visible',
    a.state.members.length === 1 &&
      a.state.self === ma.id &&
      a.state.payments.length === 1 &&
      a.state.points[0].value === 250,
  );
  await deny(
    'member cannot grant themselves points',
    alice('award', { value: 400, member: ma.id }),
    /Access denied/,
  );
  await deny(
    'member cannot collect payment',
    alice('collect', { id: a.state.payments[0].id, method: 'Cash' }),
    /Access denied/,
  );
  await deny(
    'member cannot become an owner of the same gym',
    alice('createGym', { name: 'test', owner: 'test' }),
    /Access denied/,
  );
  await alice('profile', {
    member: mb.id,
    name: 'Alice',
    phone: '123',
    state: 'Cancelled',
    plan: 999,
    goal: 'Running',
  });
  await alice('metric', { member: mb.id, weight: 150, squat: 190, date: d, note: 'Progress' });
  ok(
    'self updates ignore forged member, plan and status',
    a.state.members[0].state === 'Active' &&
      a.state.members[0].plan === p &&
      a.state.metrics[0].member === ma.id,
  );
  await deny(
    'concurrent stale edit rejected',
    owner('settings', { section: 'membership', days: 22 }),
    /Records changed/,
  );
  await sync(o);
  const coach = {
    name: 'Coach',
    phone: '123',
    email: s.email,
    availability: 'Monday',
    role: 'Trainer',
    access: ['Classes', 'Attendance'],
    active: true,
  };
  const staff = (await owner('staff', coach)).staff[0];
  await api(s, 'accept', { token: (await owner('invite', { staff: staff.id })).invite });
  ok(
    'staff only sees assigned data',
    s.state.payments.length === 0 && s.state.members[0].email === undefined && s.state.metrics.length === 0,
  );
  await deny(
    'staff cannot edit own grants',
    api(s, 'staff', { ...coach, id: staff.id, access: ['Payments'] }),
    /Access denied/,
  );
  const session = {
    trainer: staff.id,
    room: 'Studio',
    picture: 0,
    title: 'Lifting',
    time: '09:00',
    duration: 60,
    capacity: 1,
    date: '2099-01-01',
  };
  const lesson = (await api(s, 'class', session)).classes[0];
  await sync(a);
  await deny(
    'member cannot approve booking',
    alice('booking', { id: lesson.id, status: 'Approved' }),
    /Only staff/,
  );
  await alice('booking', { id: lesson.id, status: 'Pending', member: mb.id });
  await access(o, 'booking', { id: lesson.id, member: ma.id, status: 'Approved' });
  await api(b, 'login', { memberId: mb.loginId, password: '0000' });
  ok(
    'public capacity does not disclose roster',
    b.state.classes[0].booked === 1 &&
      b.state.classes[0].bookings.length === 0 &&
      b.state.staff[0].email === undefined,
  );
  await deny(
    'capacity enforced by database',
    api(b, 'booking', { id: lesson.id, status: 'Pending' }),
    /full/,
  );
  await access(o, 'rules', { ...o.state.rules, monthly: 1, streak: 1 });
  const challenge = (
    await owner('challenge', {
      name: 'Test challenge',
      from: d,
      until: d,
      target: 1,
      reward: 150,
      discount: 5,
      criteria: 'All active members',
      announce: true,
    })
  ).challenges[0];
  await access(a, 'join', { id: challenge.id });
  await access(s, 'checkin', { member: ma.id, time: '08:00' });
  await deny('one open visit per day', api(s, 'checkin', { member: ma.id, time: '09:00' }), /duplicate/);
  await api(s, 'checkout', { id: s.state.visits[0].id, time: '09:00' });
  await api(s, 'checkin', { member: ma.id, time: '10:00' });
  await sync(o);
  ok(
    'one workout award per day and one challenge increment',
    o.state.points.filter((x) => x.reason === 'Workout attendance').length === 1 &&
      o.state.challenges[0].participants[0].progress === 1,
  );
  await owner('complete', { id: challenge.id, member: ma.id });
  await deny(
    'completed challenge cannot be rewarded twice',
    owner('complete', { id: challenge.id, member: ma.id }),
    /qualifying/,
  );
  const coupon = (
    await owner('coupon', {
      code: 'SAVE',
      kind: 'Percentage',
      value: 10,
      limit: 1,
      cost: 100,
      eligibility: 'Active members',
      expires: d,
    })
  ).coupons[0];
  await access(b, 'redeem', { id: coupon.id }).then(
    () => assert.fail(),
    (e) => assert.match(e.message, /Insufficient/),
  );
  ok('cannot overdraw reward points');
  await access(a, 'redeem', { id: coupon.id, cost: 0 });
  ok('redemption uses stored cost', a.state.points[0].value === -100);
  await deny('duplicate coupon claim rejected', alice('redeem', { id: coupon.id }), /limit/);
  await alice('request', { plan: p, claim: a.state.claims[0].id, amount: 1 });
  ok(
    'request uses database price and does not grant access',
    a.state.requests[0].amount === 53.1 && a.state.members[0].expires === ma.expires,
  );
  await deny('only one pending membership request', alice('request', { plan: p }), /duplicate/);
  await access(o, 'review', { id: a.state.requests[0].id, status: 'Approved' });
  ok(
    'approval consumes voucher and records pending fee',
    o.state.claims[0].used === d &&
      o.state.payments[0].amount === 53.1 &&
      o.state.payments[0].status === 'Pending',
  );
  const payment = o.state.payments[0].id;
  await owner('collect', { id: payment, method: 'Cash' });
  await owner('refund', { id: payment });
  await deny('second refund rejected', owner('refund', { id: payment }), /No paid/);
  await owner('payment', {
    label: 'Training',
    member: mb.id,
    method: 'Cash',
    status: 'Paid',
    amount: 45,
    date: d,
  });
  await owner('expense', { name: 'Rent', category: 'Rent', amount: 12, date: d, recurring: 'Monthly' });
  await owner('machine', { name: 'Bike', condition: 'Good', date: d });
  await owner('service', {
    id: o.state.equipment[0].id,
    condition: 'Excellent',
    completed: d,
    note: 'Adjusted',
    date: d,
  });
  ok(
    'monthly expense and equipment service',
    o.state.equipment[0].history.length === 1 && o.state.expenses[0].amount === 12,
  );
  await owner('message', { member: ma.id, title: 'Private', body: 'Hello Alice', type: 'Announcement' });
  await sync(b);
  await sync(a);
  ok(
    'individual messages private',
    b.state.messages.every((x) => x.title !== 'Private') && a.state.messages[0].title === 'Private',
  );
  await alice('read', { items: ['member' + a.state.messages[0].id] });
  ok(
    'notification read state per user',
    (await sync(a)).read.length === 1 && (await sync(b)).read.length === 0,
  );
  await deny('no second gym', api(z, 'createGym', { owner: 'Other', name: 'Other gym' }), /configured owner/);
  await deny(
    'unlinked account cannot access records',
    api(z, 'checkin', { member: ma.id, time: '10:00' }),
    /Account access/,
  );
  await deny(
    'a second gym row violates the singleton constraint',
    db.query("insert into repflow.gyms(name,owner,email) values('Extra','Other','other@example.test')"),
    /duplicate/,
  );
  await owner('payment', { ...o.state.payments[0], amount: 50 });
  await owner('expense', { ...o.state.expenses[0], amount: 14 });
  await owner('machine', { ...o.state.equipment[0], name: 'Bike 2' });
  await owner('class', { ...session, id: lesson.id, capacity: 2 });
  await owner('challenge', { ...o.state.challenges[0], name: 'Renamed' });
  await owner('coupon', { ...o.state.coupons[0], code: 'NEW' });
  ok(
    'edit payment, expense, equipment, class, challenge and coupon',
    o.state.payments[0].amount === 50 &&
      o.state.expenses[0].amount === 14 &&
      o.state.equipment[0].name === 'Bike 2' &&
      o.state.classes[0].capacity === 2 &&
      o.state.challenges[0].name === 'Renamed' &&
      o.state.coupons[0].code === 'NEW',
  );
  await owner('award', { member: mb.id, value: 56, reason: 'Workout attendance' });
  await owner('useCoupon', { id: o.state.claims[1].id });
  ok('staff awards and discount usage saved', o.state.points[0].value === 56 && o.state.claims[1].used === d);
  await access(b, 'request', { plan: p });
  await access(o, 'review', { id: b.state.requests[0].id, status: 'Rejected' });
  ok(
    'rejected renewal preserves prior membership',
    o.state.requests[0].status === 'Rejected' && o.state.members[0].plan !== p,
  );
  ok('poll returns only a change flag when current', (await owner('poll')).unchanged);
  await owner('staff', { ...coach, id: staff.id, active: false });
  await deny('staff access revocation takes effect', sync(s), /disabled/);
  await owner('cancelClass', { id: lesson.id });
  ok('class cancellation cancels bookings', o.state.classes[0].bookings[0].status === 'Cancelled');
  await owner('archive', { member: ma.id });
  ok(
    'archive retains finances and revokes access',
    o.state.members.length === 1 &&
      o.state.payments.some((x) => x.member === ma.id) &&
      (await memberCall(db, 'load', {}, null, a.ticket)).code === 'MEMBER_SESSION',
  );
  await deny(
    'archived member cannot log back in',
    alice('login', { memberId: ma.loginId, password: '0000' }),
    /Check your member/,
  );
  const person1 = { name: 'Tom' },
    person2 = { name: 'Kim' };
  const monthly = (user, amount) => ({
    ...newMember(user),
    plan: undefined,
    billing: 'monthly',
    monthly_fee: amount,
    first_due: d,
  });
  await sync(o);
  await deny('reject zero fee', owner('member', monthly(person1, 0)), /positive/);
  await deny('reject negative fee', owner('member', monthly(person1, -50)), /positive/);
  await deny(
    'reject a fee combined with a plan',
    owner('member', { ...monthly(person1, 20), plan: p }),
    /not both/,
  );
  const one = (await owner('member', monthly(person1, 5000))).members[0];
  const two = (await owner('member', { ...monthly(person2, 3000), fee: 'Cash' })).members[0];
  const forOne = () => o.state.payments.filter((x) => x.member === one.id && x.monthly_due);
  const forTwo = () => o.state.payments.filter((x) => x.member === two.id && x.monthly_due);
  ok(
    'no plan ID or expiry for monthly accounts',
    one.plan === null && one.expires === null && one.next_due > d && two.plan === null,
  );
  ok(
    '5000 pending and 3000 paid independently',
    forOne()[0].amount === 5000 &&
      forOne()[0].status === 'Pending' &&
      forTwo()[0].amount === 3000 &&
      forTwo()[0].status === 'Paid',
  );
  await owner('checkin', { member: one.id, time: '07:00' });
  ok(
    'active monthly account can check in without a plan',
    o.state.visits.some((v) => v.member === one.id),
  );
  await owner('membership', { member: one.id, mode: 'Monthly', monthly_fee: 5500 });
  ok(
    'rate change preserves first invoice',
    forOne()[0].amount === 5000 && o.state.members.find((m) => m.id === one.id).monthly_fee === 5500,
  );
  await deny(
    'monthly charges cannot be reassigned',
    owner('payment', { ...forOne()[0], member: two.id, method: 'Cash', amount: 1 }),
    /cannot be corrected/,
  );
  await owner('collect', { id: forOne()[0].id, method: 'Cash' });
  ok('collection retains the cycle date', forOne()[0].monthly_due === d && forOne()[0].status === 'Paid');
  const monthlyView = await api(person1, 'login', { memberId: one.loginId, password: '0000' });
  ok(
    'monthly members see their own fee and ledger only',
    monthlyView.members.length === 1 &&
      monthlyView.members[0].monthly_fee === 5500 &&
      monthlyView.payments.length === 1,
  );
  await deny(
    'member cannot set own rate',
    api(person1, 'membership', { member: one.id, mode: 'Monthly', monthly_fee: 1 }),
    /Access denied/,
  );
  await deny(
    'monthly member cannot submit a plan renewal',
    api(person1, 'request', { plan: p }),
    /Contact your gym/,
  );
  await api(person1, 'profile', { name: 'First', phone: '555', monthly_fee: 1 });
  ok('profile edit cannot reduce contracted fee', person1.state.members[0].monthly_fee === 5500);
  await access(o, 'membership', { member: two.id, mode: 'Deactivate' });
  const post = async (date) =>
    (await db.query('select repflow.accrue($1,$2::date) n', [o.state.gym.id, date])).rows[0].n;
  ok('next month generates one charge and skips inactive account', (await post(one.next_due)) === 1);
  ok('repeating the scheduler creates no duplicate', (await post(one.next_due)) === 0);
  await sync(o);
  ok(
    'new cycle takes new rate and keeps old cycle',
    forOne().length === 2 &&
      forOne()[0].amount === 5500 &&
      forOne()[1].amount === 5000 &&
      forTwo().length === 1,
  );
  const dates = (
    await db.query(
      "select repflow.billing_date('2028-02-01',31)::text leap, repflow.billing_date('2027-02-01',31)::text feb, repflow.billing_date('2027-03-01',31)::text mar",
    )
  ).rows[0];
  ok(
    '31st billing clamps in February then returns to March 31',
    dates.leap === '2028-02-29' && dates.feb === '2027-02-28' && dates.mar === '2027-03-31',
  );
  const endOfFutureMonth = (
    await db.query(
      "select (date_trunc('month',$1::date::timestamp)+interval '4 months'-interval '1 day')::date::text future",
      [one.next_due],
    )
  ).rows[0].future;
  ok('three unattended months generate three dues on catch-up', (await post(endOfFutureMonth)) === 3);
  await sync(o);
  ok(
    'missed periods charged once each at the agreed rate',
    new Set(forOne().map((x) => x.monthly_due)).size === 5 &&
      forOne().filter((x) => x.amount === 5500).length === 4 &&
      forTwo().length === 1,
  );
  await db.query('update repflow.members set joined=$2::date-100,next_due=$2::date-80 where id=$1', [
    two.id,
    d,
  ]);
  await owner('membership', { member: two.id, mode: 'Activate' });
  ok(
    'reactivation skips suspended cycles',
    forTwo().length <= 2 && o.state.members.find((m) => m.id === two.id).next_due > d,
  );
  await owner('membership', { member: two.id, mode: 'Assign', plan: p, method: 'Pending' });
  let switched = o.state.members.find((m) => m.id === two.id);
  ok(
    'moving to a package clears the recurring schedule',
    switched.plan === p && switched.monthly_fee === null && switched.next_due === null,
  );
  await owner('membership', {
    member: two.id,
    mode: 'Monthly',
    monthly_fee: 3200,
    first_due: switched.expires,
  });
  switched = o.state.members.find((m) => m.id === two.id);
  ok(
    'moving from a plan supports a later first fee',
    switched.plan === null &&
      switched.monthly_fee === 3200 &&
      switched.next_due > d &&
      forTwo().every((x) => x.amount === 3000),
  );
  await owner('archive', { member: one.id });
  const oldCount = forOne().length;
  await post(switched.next_due);
  await sync(o);
  ok(
    'archived account is skipped, scheduled member billed',
    forOne().length === oldCount && forTwo()[0].amount === 3200,
  );
  await deny(
    'signed-in app users cannot trigger a custom billing date',
    db.transaction(async (t) => {
      await t.query('set local role authenticated');
      await t.query('select repflow.accrue(1,current_date)');
    }),
    /permission denied/,
  );
  ok(
    'cron function safe to rerun',
    Number((await db.query('select repflow.post_monthly_dues() n')).rows[0].n) === 0,
  );
  console.log(passed + ' database checks passed');
}
if (import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) {
  const { PGlite } = await import('@electric-sql/pglite');
  const { pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto');
  const db = new PGlite({ extensions: { pgcrypto } });
  try {
    await verify(db);
  } finally {
    await db.close();
  }
}
