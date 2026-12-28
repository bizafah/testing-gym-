# RepFlow 3 verification

## Local results

| Area | Observed result |
| --- | --- |
| Database | 81 checks passed on PostgreSQL 17 and again in PGlite. Concurrent stale writes allowed only one save. |
| Owner installation | An empty Auth list, a sole unconfirmed user and multiple users on a fresh project stopped the transaction. Only the original owner ID could initialize the gym after an email change. |
| Upgrade | Local RepFlow 2 fixtures retained the linked owner, gym, member, monthly rate and paid record. A previously reserved owner email also worked before first login. |
| Separate projects | With the same member email in two independent databases, invitation codes were separate. Collecting 5,000 in one left 3,000 pending in the other. |
| Browser | Chromium ran through 52 successful database requests with no uncaught JavaScript errors, including owner sign-in, member and staff invitations, fees, plans, attendance, settings, reports and payment collection. |
| Activation | A signed-in dashboard and an open form both changed to the paused page. Reactivation preserved the payment history. |
| Build and server | Active, paused and reactivated builds were tested with the JavaScript function. The paused build contained only index.html. Suspended requests received HTTP 403 with no database calls. An incorrect key format or activation value failed closed. |
| Local launcher | Tested missing configuration, enabled, paused and re-enabled states. SQL, config source, server source and tests stayed outside the public site. |

The tests ran locally with disposable PostgreSQL databases. The browser used simulated email authentication and a local bridge from the JavaScript API to the SQL functions. No real emails were sent. Hosted Supabase, Cron and a live Vercel deployment still need a check on each customer's project.

## Reproduce the core checks

Use Node.js 22 or newer in a separate development copy. The extra packages below are only for tests.

```sh
node deployment.mjs
npm install --no-save @electric-sql/pglite@0.6.4 playwright@1.62.1
npx playwright install chromium
node install.mjs
node verify.mjs
node isolation.mjs
node browser.mjs
```

The separate native PostgreSQL, concurrency, prior-version upgrade and local launcher checks were run in the development environment.
