// Install the exact same SQL, without edits, in two isolated projects.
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
    const db = new PGlite();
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
      email: 'member@example.test',
      phone: '555',
      billing: 'monthly',
      monthly_fee: amount,
      joined: gym.today,
      fee: 'Pending',
    });
    entry.buyer = buyer;
    entry.member = await account(db, 'member@example.test');
    entry.token = (await call(db, buyer, 'invite', { member: buyer.state.members[0].id })).invite;
  }
  for (const [i, entry] of projects.entries()) {
    const { db, name, buyer, member, amount, token } = entry;
    const other = projects[1 - i];
    await assert.rejects(call(db, member, 'accept', { token: other.token }), /invite code/i);
    const portal = await call(db, member, 'accept', { token });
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
    'PASS two independent databases, same member email, separate owner setup, invitations, rates and payment status',
  );
} finally {
  for (const { db } of projects) await db.close();
}
