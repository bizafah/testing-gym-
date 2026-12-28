// Offline tests of the member session, QR authorization and gym clock.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { initialize, account, memberCall, call, sql } from './verify.mjs';
import assert from 'node:assert/strict';
const db = new PGlite({ extensions: { pgcrypto } });
try {
  const owner = await initialize(db);
  const first = await call(db, owner, 'createGym', {
    name: 'Example Fitness',
    owner: 'Owner',
    timezone: 'Asia/Karachi',
  });
  const code = first.gym.attendanceKey;
  assert.match(code, /^[a-f0-9-]{36}$/);
  const add = async (name) =>
    (
      await call(db, owner, 'member', {
        name,
        phone: '12345',
        billing: 'monthly',
        monthly_fee: 3000,
        joined: first.today,
        fee: 'Pending',
      })
    ).members[0];
  const a = await add('First'),
    b = await add('Second'),
    c = await add('Third');
  const users = await Promise.all(
    [a, b, c].map((m) => memberCall(db, 'login', { memberId: m.loginId, password: '0000' })),
  );
  const send = (i, action, payload = {}) =>
    memberCall(db, action, payload, first.gym.revision, users[i].sessionToken);
  assert.equal(users[0].version, 5);
  assert.equal(JSON.stringify(users).includes(code), false);
  const helper = await account(db, 'reception@example.test');
  const staff = (
    await call(db, owner, 'staff', {
      name: 'Desk',
      email: helper.email,
      phone: '444',
      role: 'Receptionist',
      access: ['Attendance'],
      active: true,
      availability: 'Daily',
    })
  ).staff[0];
  await call(db, helper, 'accept', { token: (await call(db, owner, 'invite', { staff: staff.id })).invite });
  assert.equal(helper.state.gym.attendanceKey, code);
  await assert.rejects(call(db, helper, 'rotateAttendance', {}), /Access denied/);
  await assert.rejects(send(0, 'rotateAttendance'), /Access denied/);
  await assert.rejects(send(0, 'checkin', { member: b.id, time: '12:00' }), /Access denied/);
  assert.equal((await memberCall(db, 'qrCheckin', { code })).code, 'MEMBER_SESSION');
  for (const wrong of [null, '', a.loginId, 'REPFLOW-' + a.id, code + '0'])
    await assert.rejects(send(0, 'qrCheckin', { code: wrong }), /invalid or has been replaced/);
  await call(db, owner);
  const enable = async (allowQR) => call(db, owner, 'settings', { section: 'attendance', grace: 3, allowQR });
  await enable(false);
  assert.equal(owner.state.gym.attendanceKey, undefined);
  await assert.rejects(send(0, 'qrCheckin', { code }), /disabled/);
  await enable(true);
  await db.exec(sql);
  assert.equal((await call(db, owner)).gym.attendanceKey, code);
  console.log(
    'PASS only authorized operators see the gym code, invalid attempts are rejected, settings and reinstall retain the poster',
  );
  const now = async () =>
    (
      await db.query(
        "select to_char(clock_timestamp() at time zone 'Asia/Karachi','YYYY-MM-DD HH24:MI') as stamp",
      )
    ).rows[0].stamp;
  const before = await now();
  const scan = await send(0, 'qrCheckin', { member: b.id, date: '2000-01-01', time: '99:99', code });
  assert.equal(scan.attendanceStatus, 'recorded');
  assert.equal(scan.visits.length, 1);
  const v = scan.visits[0];
  assert.equal(v.member, a.id);
  assert.ok([before, await now()].includes(v.date + ' ' + v.start));
  assert.equal(scan.points.filter((x) => x.reason === 'Workout attendance').length, 1);
  const repeat = await send(0, 'qrCheckin', { code });
  assert.equal(repeat.attendanceStatus, 'already');
  assert.equal(repeat.gym.revision, scan.gym.revision);
  assert.deepEqual(repeat.points, scan.points);
  const different = await send(1, 'qrCheckin', { code });
  assert.equal(different.visits.length, 1);
  assert.equal(different.visits[0].member, b.id);
  await assert.rejects(send(1, 'selfCheckout', { visit: v.id }), /No matching/);
  const out = await send(0, 'selfCheckout', { visit: v.id });
  assert.equal(out.attendanceStatus, 'checkedOut');
  assert.ok(out.visits[0].end);
  assert.equal((await send(0, 'qrCheckin', { code })).visits.length, 1);
  await assert.rejects(send(0, 'selfCheckout', { visit: v.id }), /No matching/);
  console.log(
    'PASS session and gym clock determine the visit, repeat scans and check-outs never duplicate visits or points',
  );
  await call(db, owner);
  await call(db, owner, 'rotateAttendance');
  const newCode = owner.state.gym.attendanceKey;
  assert.notEqual(newCode, code);
  await assert.rejects(send(2, 'qrCheckin', { code }), /replaced/);
  assert.equal((await send(2, 'qrCheckin', { code: newCode })).attendanceStatus, 'recorded');
  await call(db, owner);
  assert.equal(owner.state.visits.length, 3);
  await call(db, owner, 'membership', { member: c.id, mode: 'Deactivate' });
  assert.equal((await send(2, 'qrCheckin', { code: newCode })).code, 'MEMBER_SESSION');
  await db.exec(sql);
  assert.equal((await call(db, owner)).gym.attendanceKey, newCode);
  assert.equal(owner.state.visits.length, 3);
  console.log(
    'PASS replacing the poster invalidates old copies, disabled sessions fail and history survives reinstall',
  );
} finally {
  await db.close();
}
