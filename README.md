# RepFlow 5 · Gym QR attendance

One gym uses one Supabase project, one private GitHub repository and one Vercel project. The gym owner and invited staff keep their email and password sign-in. Members use a Member ID and a password. The app uses Supabase PostgreSQL for records and member sessions.

## Update an existing RepFlow 4 or 3 gym

1. Back up your database and keep a copy of your working repository, especially `config.js`. Choose a quiet time to update the database and website together. Ask anyone using the old member login to sign out.
2. Extract the ZIP. Copy your working `config.js` into the extracted files, replacing the example. Keep the same gym name, project URL, publishable key and activation setting.
3. In the **same gym's Supabase project**, open **SQL Editor → New query**, paste the entire new `install.sql` and run it once. Keep the existing owner and Auth users. The separate SQL download is an identical copy, so only run one of them.
4. Check the result below. If the owner or project is unexpected, stop and verify the project before deploying.
5. Replace the previous RepFlow files in your repository with the extracted files. Keep `index.html`, `config.js`, `vercel.json`, `package.json` and the other files at the root. The only source subfolder is `api/`, containing `gym.js`. Remove the old RepFlow source folders from the new version. Keep unrelated repository files. Push to the production branch and wait for the Vercel deployment to finish. The Vercel root must be the repository root.
6. Reload the website and sign in under **Owner / Staff**. Open **Attendance → Gym QR code** on your live website. If the button is missing, check **Settings → Attendance settings → Allow QR check-in**.
7. Existing RepFlow 4 members keep their IDs and passwords. If upgrading from RepFlow 3, give members their new IDs privately from **Members → View → Member login**. Old member email logins and invitations no longer work for member access.

The installer creates missing IDs for nonarchived members. It keeps existing gym data, member records, attendance, payments and prior emails. Only active members can sign in. Running this installer again preserves the new IDs and changed passwords. A combined database with several gyms needs a separate migration.

## Start a new gym

1. Use a fresh Supabase project in the customer's account. Create and confirm the owner in **Authentication → Users** with an email and password. Check that this is the only Auth user before the first installation. If the project already contains other accounts, verify the project and owner before proceeding. Keep those accounts intact.
2. In **SQL Editor** run `install.sql` once. The script sets up the tables, access controls, functions and pgcrypto extension. Keep the `repflow` schema private. The app calls the public functions through the Supabase Data API.
3. Edit the four settings in `config.js`. Use the matching publishable key. Keep database passwords, service role keys and secret keys out of the repository.

   ```js
   export default {
     gymName: 'Power Fitness',
     supabaseUrl: 'https://YOUR_PROJECT_REF.supabase.co',
     supabaseKey: 'sb_publishable_REPLACE_ME',
     activate: true,
   };
   ```

4. Put the extracted files at the root of a new private GitHub repository. Import it into Vercel using the root directory and the **Other** preset. The included `vercel.json` runs `node build.mjs` and publishes the generated `dist` output along with the `/api/gym` function. Keep the source files and the API together in the repo. There is no need to upload a generated output directory.
5. In **Supabase → Authentication → URL Configuration**, set the site URL and allowed redirect URL to your deployed HTTPS address with its trailing slash. Add the local preview URL if required. Configure email delivery for staff confirmations and owner or staff password resets.
6. On the website select **Owner / Staff**, sign in and choose **Set up this gym**. Confirm the name, time zone and currency. Subsequent logins open the dashboard.

## Check the SQL result

| Column | Expected value |
| --- | --- |
| repflow_version | 5 |
| gym_owner | The linked gym owner's email |
| repflow_tables | 27 |
| rls_enabled | 27 |
| signed_in_access | true |
| anonymous_access | false |
| cron_enabled | true or false |

The access columns check the owner and staff function. The separate member function checks the Member ID and password at sign-in and a session token for subsequent requests. It restricts each member to their own records and allowed gym information. The app catches up missed dues during normal use. To schedule dues while nobody is signed in, enable Supabase Cron and rerun the installer.

## Give a member access

1. As the owner, open **Members → Add member**. Enter the member's name, phone and billing details. Choose a personal monthly fee and first due date, or choose a fixed-term plan. Member email is unnecessary.
2. Save the member. Select **Copy ID** and privately give the member their ID and starting password `0000`. The login ID is separate from the gym QR and referral code.
3. The member opens the gym's website, selects **Member** and enters the ID and password. Spaces, hyphens and letter case do not affect the ID. No member sign-up, email verification or Supabase Auth account is required.
4. Ask the member to use **My profile → Change password** immediately. The change is optional. Anyone with the full ID can sign in using the shared starting password until it is changed. Personal passwords must have at least 8 characters and fit within 72 bytes.
5. To find the ID later, open **Members → View → Member login**. If a member forgot their password or exposed their ID, first verify their identity. Use **Reissue ID** to disable the previous ID, end the session and give them a new ID with `0000`. This keeps the same member, payments and attendance. The owner cannot read a personal password.

Five incorrect password attempts lock the login for 15 minutes. A member session lasts up to 12 hours. Signing in on a second device replaces the first session. Signing out or deactivating the member ends the session. Staff use **Invite** on their staff record and the existing email process.

## Display the gym QR code

1. Open the **live production HTTPS address** you want members to keep using. Check the host name below the QR. A localhost or preview address on the printout can prevent members from reaching your site.
2. Open **Attendance → Gym QR code**. Leave it visible on the owner screen or select **Print poster** for the wall. You can also use **Save QR** for a separate SVG. The white margin around the black squares helps the camera read the code.
3. Test the poster with one member. The same code serves the whole gym. You can open it again or rerun the installer without replacing it. The signed-in member's account identifies who checks in. Retire old personal QR passes.
4. **Replace QR code** is an owner-only action for a lost or shared poster. Confirming invalidates all previous copies. Print the new one. If you change the production domain, display and print the code from the new domain.

Anyone with a photo of a static QR can open it remotely. Treat each scan as a member reporting their visit. The code cannot verify physical presence. Keep the owner device under staff control while displaying the poster. No camera images are sent to the server.

### Member check-in

- Use the phone's regular camera, scan the poster, open the link and sign in as a member if prompted. Check the displayed name and tap **Check in**.
- Alternatively, sign in on the gym site and tap **Scan gym QR** from the dashboard or **Attendance**. Allow camera access, center the gym QR inside the frame, then confirm **Check in**. The scanner processes frames locally and stops when dismissed or after reading a gym code.
- Members can choose **Check out** on leaving. The first visit marks the calendar and awards any configured attendance points. Additional scans of the same day do not create another visit, even after checkout. The gym owner or authorized staff can record a separate return visit manually.
- For a member without a camera, use **Attendance → Check in** at the desk. Select the person, check the time and save. To switch off scanning temporarily, use **Settings → Attendance settings**. The existing QR works again when you switch it back on.
- The database checks the session, gym code, setting and membership eligibility. It records the date and time using the gym's configured time zone. An owner or staff member viewing the log may need to refresh to see a new visit immediately.

### Member calendar

Open **Attendance** and use the arrows to browse months. Tap a colored date to see check-in and check-out times. The daily, weekly and monthly log below remains available.

| Mark | Meaning |
| --- | --- |
| Green check | At least one visit was recorded that day |
| Red dash | A past date with no visit on record, including rest days |
| Gray | Future days, dates before joining, dates beyond the current plan and grace period, or today before check-in |
| Orange outline | Today in the gym's time zone |

The calendar reflects recorded visits. It does not assume a weekly class schedule or exclude gym holidays.

## Record payments

- For a new payment, go to **Payments → Record payment**. Select the member from the alphabetized dropdown, enter the details and choose **Save payment**. The list shows the ID ending. Duplicate names also show the phone ending when available.
- For a specific person, go to **Members → View → Payments → Record payment**. The dropdown starts with that member selected. **Correct** also opens with the original member selected for eligible payments.
- For an existing monthly charge, use **Payments → Monthly dues → Collect**. This marks the outstanding charge as paid. Recording another payment would create a separate entry.
- Each monthly rate can differ. Use **Memberships → Monthly fees → Edit rate** to change future charges. RepFlow records payments received outside the app.

## Run locally

Use Node.js 20 or newer. Open a terminal at the project root and run the following command.

```sh
node start.mjs
```

Visit [http://127.0.0.1:8000/](http://127.0.0.1:8000/). The configured database receives real changes. Use a separate test project for test data. No dependency installation is needed for normal operation. After changing the configuration, stop the server with Ctrl+C and start it again. Opening the HTML file directly bypasses the required API.

## Pause or restore

Set `activate: false` to pause, or `activate: true` to restore. Save the boolean without quotes. For Vercel push the change and wait for the production deployment to finish. Then check your current production domain. Open tabs check on the next request, when brought back into view or approximately every 45 seconds while connected.

A paused build shows **Access paused** and the app's API rejects requests. This setting applies to that deployment only. Protect old and preview URLs and retire older copies. The Supabase project, its direct API, Auth users, stored records and scheduled jobs remain independent of the switch.

See [RESULTS.md](RESULTS.md) for test coverage. The app bundles the [Supabase client](SUPABASE-LICENSE.txt) and the [jsQR 1.4.0 decoder](JSQR-LICENSE.txt) under their respective licenses.
