// Standalone regression tests. No live project, emails, passwords or service key.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import assert from 'node:assert/strict';
import { initialize, call, memberCall, sql } from './verify.mjs';
import { gateway } from './gateway.js';
const db = new PGlite({ extensions: { pgcrypto } });
try {
  const owner = await initialize(db);
  const first = await call(db, owner, 'createGym', { name: 'Club', owner: 'Sam', timezone: 'UTC' });
  const add = async () =>
    (
      await call(db, owner, 'member', {
        name: 'Same Name',
        phone: '123',
        joined: first.today,
        fee: 'Pending',
        monthly_fee: 5000,
        billing: 'monthly',
      })
    ).members[0];
  const a = await add(),
    b = await add();
  assert.ok(a.loginId.length === 16 && a.loginId !== b.loginId);
  assert.equal(Number((await db.query('select count(*) n from auth.users')).rows[0].n), 1);
  const login = (password, memberId = a.loginId) => memberCall(db, 'login', { memberId, password });
  const request = (ticket, op = 'load', payload = {}) =>
    memberCall(db, op, payload, owner.state.gym.revision, ticket);
  assert.equal((await login('0000', String(a.id))).code, 'MEMBER_LOGIN');
  assert.equal((await login('0000', a.code)).code, 'MEMBER_LOGIN');
  assert.equal((await request('a'.repeat(64))).code, 'MEMBER_SESSION');
  await assert.rejects(
    db.transaction(async (t) => {
      await t.query('set local role anon');
      await t.query('select * from repflow.member_access');
    }),
    /permission denied/,
  );
  await assert.rejects(
    db.transaction(async (t) => {
      await t.query('set local role authenticated');
      await t.query('select * from repflow.member_access');
    }),
    /permission denied/,
  );
  console.log(
    'PASS two members with the same name and no email, one Auth user, protected credentials, QR and referral numbers rejected',
  );
  for (let n = 1; n <= 5; n++)
    assert.equal((await login('wrong')).code, n === 5 ? 'MEMBER_LIMIT' : 'MEMBER_LOGIN');
  assert.equal((await login('0000')).code, 'MEMBER_LIMIT');
  assert.equal((await login('0000', b.loginId)).self, b.id);
  await db.query("update repflow.member_access set locked_until=now()-interval '1 second' where member=$1", [
    a.id,
  ]);
  const start = await login('0000', a.loginId.toLowerCase().match(/.{4}/g).join(' '));
  assert.equal(start.self, a.id);
  assert.equal(start.members.length, 1);
  assert.equal(start.members[0].starter, true);
  assert.ok(!JSON.stringify(start).includes(b.loginId));
  const ticket = start.sessionToken;
  assert.equal(
    (await request(ticket, 'password', { old: 'wrong', next: 'sample-good-9' })).code,
    'MEMBER_LOGIN',
  );
  await assert.rejects(request(ticket, 'password', { old: '0000', next: 'short' }), /at least 8/);
  await assert.rejects(request(ticket, 'password', { old: '0000', next: 'x'.repeat(73) }), /72 bytes/);
  const updated = await request(ticket, 'password', { old: '0000', next: 'sample-good-9' });
  const saved = (
    await db.query(
      "select pass_hash,encode(session_digest,'hex') digest from repflow.member_access where member=$1",
      [a.id],
    )
  ).rows[0];
  assert.ok(saved.pass_hash.startsWith('$2') && !saved.pass_hash.includes('sample-good'));
  assert.ok(saved.digest !== updated.sessionToken);
  assert.ok(!JSON.stringify(updated).includes(saved.pass_hash));
  assert.equal(updated.members[0].starter, false);
  assert.equal((await request(ticket)).code, 'MEMBER_SESSION');
  await db.exec(sql);
  assert.equal((await login('0000')).code, 'MEMBER_LOGIN');
  const again = await login('sample-good-9');
  assert.equal(again.self, a.id);
  assert.equal((await request(updated.sessionToken)).code, 'MEMBER_SESSION');
  assert.equal(
    (await request(again.sessionToken, 'profile', { _context: b.id, name: 'Other' })).code,
    'MEMBER_CHANGED',
  );
  await request(again.sessionToken, 'logout');
  assert.equal((await request(again.sessionToken)).code, 'MEMBER_SESSION');
  console.log(
    'PASS lockout, password policy, hashing, credentials preserved on reinstall, session renewal, stale tabs and logout',
  );
  const old = await login('sample-good-9');
  await call(db, owner);
  await call(db, owner, 'reissueMember', { member: a.id });
  const fresh = owner.state.members.find((m) => m.id === a.id);
  assert.notEqual(fresh.loginId, a.loginId);
  assert.equal((await request(old.sessionToken)).code, 'MEMBER_SESSION');
  assert.equal((await login('sample-good-9')).code, 'MEMBER_LOGIN');
  const reset = await login('0000', fresh.loginId);
  assert.equal(reset.self, a.id);
  assert.equal(reset.payments.length, 1);
  await call(db, owner, 'membership', { member: a.id, mode: 'Deactivate' });
  assert.equal((await request(reset.sessionToken)).code, 'MEMBER_SESSION');
  assert.equal((await login('0000', fresh.loginId)).code, 'MEMBER_LOGIN');
  await call(db, owner, 'membership', { member: a.id, mode: 'Activate' });
  assert.equal((await request(reset.sessionToken)).code, 'MEMBER_SESSION');
  assert.equal((await login('0000', fresh.loginId)).self, a.id);
  console.log('PASS owner reissue, revocation, inactive member denied and original history preserved');
  const config = {
    gymName: 'Club',
    supabaseUrl: 'https://testing0123456.supabase.co',
    supabaseKey: 'sb_publishable_TEST_FIXTURE_ONLY_LOCAL',
    activate: true,
  };
  const api = async (action, payload, cookie = '', origin = 'same-origin') =>
    gateway(
      new Request('https://club.example.test/api/gym', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-repflow-project': 'testing0123456',
          'sec-fetch-site': origin,
          cookie,
        },
        body: JSON.stringify({ portal: 'member', action, payload }),
      }),
      config,
      async (url, opt) => {
        assert.equal(opt.headers.Authorization, undefined);
        assert.ok(url.endsWith('/repflow_member_api'));
        const args = JSON.parse(opt.body);
        return Response.json(
          await memberCall(db, args.action, args.payload, args.expected_revision, args.session_token),
        );
      },
    );
  const signin = await api('login', { memberId: fresh.loginId, password: '0000' });
  const cookie = signin.headers.get('set-cookie');
  for (const attr of ['__Host-', 'HttpOnly', 'SameSite=Strict', 'Secure', 'Path=/'])
    assert.ok(cookie.includes(attr));
  assert.equal((await signin.json()).sessionToken, undefined);
  assert.equal((await api('load', {}, cookie, 'cross-site')).status, 403);
  assert.equal((await api('load', {})).status, 401);
  assert.equal((await (await api('load', {}, cookie)).json()).self, a.id);
  config.activate = false;
  assert.equal((await api('load', {}, cookie)).status, 403);
  config.activate = true;
  await db.query("update repflow.member_access set expires_at=now()-interval '1 hour' where member=$1", [
    a.id,
  ]);
  assert.equal((await api('load', {}, cookie)).status, 401);
  console.log(
    'PASS production session cookie flags, no token in browser JSON, cross-site denial, activation switch and expiry',
  );
} finally {
  await db.close();
}
