# RepFlow 4 verification

These checks used disposable local databases and Chromium. The browser ran the packaged interface and JavaScript API with simulated Supabase email authentication and a local bridge to the SQL functions. No real email was sent. The tests did not change any hosted Supabase or Vercel project.

| Area | Observed result |
| --- | --- |
| Database | 83 checks passed on PostgreSQL 17 and again on PGlite. Only one concurrent write using the same revision succeeded. |
| Upgrade | A RepFlow 3 test installation retained its linked owner, visits, rates, payments and notification status. Old member email logins and invites lost portal access. Reinstalling preserved new IDs and changed passwords. |
| Setup | A missing owner, an unconfirmed owner and multiple users in a fresh project stopped the transaction. Changing the existing owner's email preserved the link by account ID. |
| Member access | Two people with the same name received distinct IDs without creating new Auth users. Tested password hashing, change, lockout, sign-out, expiry, reissue, disabled accounts and session replacement. Attendance and referral numbers failed as login IDs. |
| Payments | The alphabetical dropdown showed both ID and phone endings for matching names. Selecting the second person saved the payment on that record. Opening the correction form and recording from a profile both preselected the expected member. |
| Browser | Chromium completed 57 successful API requests with no uncaught JavaScript errors. Checks covered desktop and mobile login layouts, the owner dashboard, staff invitation, adding members, password changes, member permissions, fees, reports, attendance, classes and rewards. |
| Isolation | Independent databases with the same member name kept separate IDs, rates and payment histories. A member could only read their own profile and ledger. |
| Gateway | Verified production cookie flags, absence of session tokens in browser JSON, cross-site request rejection and invalid configuration handling. |
| Activation | Pausing replaced open screens and forms. The paused build published one HTML page. The API returned 403 without forwarding requests. Reactivation preserved payment history. |
| Local preview | Tested invalid configuration, activation, pause and recovery. The local server restricted static file access to browser assets. |

## Optional developer checks

Use Node.js 22 or newer and a separate development copy. These optional dependencies are for tests only. The installer test creates a temporary in-memory database.

```sh
node deployment.mjs
npm install --no-save @electric-sql/pglite@0.6.4 playwright@1.62.1
npx playwright install chromium
node install.mjs
node verify.mjs
node isolation.mjs
node member-tests.mjs
node browser.mjs
```

Native PostgreSQL, concurrent writes, the prior-version upgrade and the local HTTP launcher were also checked separately in the development environment. Confirm the linked owner, sign-in, data and member dropdown on the actual deployment after upgrading.
