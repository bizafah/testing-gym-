# RepFlow • One gym per repository

Keep a clean copy of this folder. For each new gym, make a copy, edit **config.js**, and use a separate private GitHub repository and Vercel project. Every gym keeps its own Supabase project. There are no setup prompts, project IDs to type at launch or customer deployment folders.

## First installation

1. **Edit config.js.** Paste the gym name, the Supabase project URL and the matching publishable key. Leave `activate: true`. The template contains placeholders. Use only the key beginning with `sb_publishable_`. Never enter a database password, secret key or service role key.

   ```js
   export default {
     gymName: 'Power Fitness',
     supabaseUrl: 'https://YOUR_PROJECT_REF.supabase.co',
     supabaseKey: 'sb_publishable_REPLACE_ME',
     activate: true,
   };
   ```

2. **Create a private GitHub repo.** Put the contents of this folder at the repository root. You should see `config.js`, `package.json`, `vercel.json`, `gym.js` and `index.html` together. Keep control of this repo and the Vercel project if you manage the subscription.

3. **Add the owner first.** Open the gym's Supabase project. In **Authentication → Users**, create the owner's email/password account and confirm it. Verify that this is the only user in a fresh project. Do this before publishing the site or accepting other sign-ups. The gym owner uses this app login to sign in.

4. **Run install.sql once.** In that same project's **SQL Editor**, paste and run the entire file with no edits. Check that `gym_owner` is the correct email, both table counts are 26, signed-in access is true and anonymous access is false. The installer records the verified owner's Auth user ID. The Cron flag can be false. Keep the repflow schema private.

5. **Deploy to Vercel.** Import the GitHub repo as a new project. Select the folder containing `vercel.json` as the root, use the **Other** preset if prompted, leave build settings at their defaults, and deploy. Vercel runs `node build.mjs` and serves the generated assets with a JavaScript function at `/api/gym`. Use the whole repo. Publishing just the site folder will leave out the function.

6. **Configure sign-in links.** In Supabase **Authentication → URL Configuration**, set the Site URL and allowed redirect URL to the gym's production HTTPS address, including its trailing slash. Allow the local URL below for local tests. Keep email confirmation enabled for new sign-ups. Configure [custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) for confirmation and password reset emails to users outside the project team.

7. **Sign in.** The owner clicks **Sign in** with the email and password from step 3. On first login, select **Set up this gym**, enter the owner's name, confirm the time zone and choose the currency. The gym name comes from config.js. The dashboard opens directly on subsequent logins.

## Local testing

Use Node.js 20 or newer. Open a terminal in the folder containing config.js and run the following command.

```sh
node start.mjs
```

Open [http://127.0.0.1:8000/](http://127.0.0.1:8000/). No npm install is needed to run the app. To apply a local config change, press Ctrl+C and run the same command again. The local server connects to the configured project, so use test data only in a test project.

## Pause or restore the app

| What you need | Set in config.js |
| --- | --- |
| Pause all owner, staff and member access through this app | `activate: false` |
| Restore the app | `activate: true` |

Use the exact boolean without quotes. Commit and push to the production branch. Wait for the new Vercel **Production** deployment to be ready and check the production URL. A local edit alone has no effect on an already deployed site. Keep [Standard Protection](https://vercel.com/docs/deployment-protection#standard-protection) enabled on Vercel for preview and older deployment URLs. Share only the current production domain. Retire any separately hosted older copies.

A paused build publishes only a neutral **Access paused** page. The app's server also refuses data requests. A connected tab sees the change on the next request, visibility check or regular check about every 45 seconds. Pausing does not delete records, cancel members' dues, disable Supabase Auth or prevent the project owner from accessing their own database. Supabase Cron can still run. A customer controlling their own copy of the code or hosting can run that copy independently.

## Existing RepFlow dedicated project

Back up the database before upgrading. Use the same project URL, publishable key and linked owner. Keep the original owner account. Run this version's install.sql once. An existing configured gym can have staff and members. The installer preserves the original gym and login links, including the reserved owner email on a previously configured project. If the owner account has yet to be created, create and confirm that exact email first.

A fresh project with multiple users and no prior owner mapping cannot be linked automatically. Stop and check which project you selected. Do not delete other users to force the install. A combined multi-gym database requires a separate migration.

## Gym operations

- Under **Members → Add member**, choose an individual monthly fee or an optional fixed-term plan. Monthly fees can differ by member. Select a first due date and record payment only when received.
- **Memberships → Monthly fees → Edit rate** changes future dues. **Payments → Monthly dues → Collect** records a payment against an existing charge. The app records money received outside RepFlow.
- The owner can create a code using **Invite** on a member or staff record. Share it privately. The person creates an account with the matching email, confirms it and chooses **Join a gym**. The code is valid for 48 hours.
- Regular app use posts any missed dues. Optionally enable [Supabase Cron](https://supabase.com/docs/guides/cron/quickstart) before installing, or rerun install.sql after enabling Cron, to run billing when nobody is signed in.

For developer checks see [RESULTS.md](RESULTS.md). The Supabase client license is in SUPABASE-LICENSE.txt.
