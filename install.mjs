// The installer obtains the verified owner's ID once, before the website opens.
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { account, bootstrap, call, sql } from './verify.mjs';
const db = new PGlite({ extensions: { pgcrypto } });
async function rejectInstall(reason) {
  await assert.rejects(db.exec(sql), reason);
  await db.exec('rollback');
}
try {
  await db.exec(bootstrap);
  await rejectInstall(/exactly one Auth user/);
  const owner = await account(db, 'buyer@example.test', false);
  await rejectInstall(/confirm the gym owner/);
  await db.query('update auth.users set email_confirmed_at=now() where id=$1', [owner.id]);
  const extra = await account(db, 'other@example.test');
  await rejectInstall(/exactly one Auth user/);
  assert.equal((await db.query("select to_regnamespace('repflow') is null as clean")).rows[0].clean, true);
  console.log('PASS zero, unconfirmed and multiple users all fail before committing any schema');
  await db.query('delete from auth.users where id=$1', [extra.id]);
  await db.exec(sql);
  await db.query('update auth.users set email=$1 where id=$2', ['changed@example.test', owner.id]);
  const different = await account(db, owner.email);
  await db.exec(sql);
  assert.equal((await call(db, different)).canSetup, false);
  assert.equal((await call(db, owner)).canSetup, true);
  await assert.rejects(
    call(db, different, 'createGym', { owner: 'New user', name: 'Test' }),
    /configured owner/,
  );
  await call(db, owner, 'createGym', { name: 'First Gym', owner: 'Alex', timezone: 'UTC' });
  await db.exec(sql);
  assert.equal((await call(db, owner)).gym.name, 'First Gym');
  console.log('PASS original owner stays linked by ID after email change and reinstall');
} finally {
  await db.close();
}
