// Install the exact same SQL, without edits, in two isolated projects.
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { initialize, account, call } from './verify.mjs';
const projects = [];
try {
  for (const [name, amount] of [
    ['north', 5000],
    ['south', 3000],
  ]) {
    const email = name + '@example.test';
    const db = new PGlite({ extensions: { pgcrypto } });
    const entry = { db, name, amount };
    projects.push(entry);
    const buyer = await initialize(db, email);
    const unrelated = await account(db, (name === 'north' ? 'south' : 'north') + '@example.test');
    assert.equal((await call(db, unrelated)).canSetup, false);
    assert.equal((await call(db, buyer)).canSetup, true);
    const gym = await call(db, buyer, 'createGym', {
      owner: name,
      name,
      timezone: 'Asia/Karachi',
      currency: 'PKR',
    });
    await call(db, buyer, 'member', {
      name: 'Same member',
      phone: '555',
      billing: 'monthly',
      monthly_fee: amount,
      joined: gym.today,
      fee: 'Pending',
    });
    entry.buyer = buyer;
    entry.member = {};
    entry.token = buyer.state.members[0].loginId;
  }
  for (const [i, entry] of projects.entries()) {
    const { db, name, buyer, member, amount, token } = entry;
    const other = projects[1 - i];
    await assert.rejects(
      call(db, member, 'login', { memberId: other.token, password: '0000' }),
      /Check your member/i,
    );
    const portal = await call(db, member, 'login', { memberId: token, password: '0000' });
    await assert.rejects(
      call(db, member, 'qrCheckin', { code: other.buyer.state.gym.attendanceKey }),
      /invalid or has been replaced/,
    );
    assert.equal(portal.gym.name, name);
    assert.equal(portal.payments.length, 1);
    assert.equal(portal.payments[0].amount, amount);
    assert.equal((await call(db, buyer)).members.length, 1);
  }
  const [north, south] = projects;
  await call(north.db, north.buyer, 'collect', { id: north.buyer.state.payments[0].id, method: 'Cash' });
  assert.equal((await call(north.db, north.member)).payments[0].status, 'Paid');
  assert.equal((await call(south.db, south.member)).payments[0].status, 'Pending');
  console.log(
    'PASS two independent databases, same member name, separate owner setup, member IDs, rates and payment status',
  );
} finally {
  for (const { db } of projects) await db.close();
}
