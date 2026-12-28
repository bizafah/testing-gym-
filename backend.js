'use strict';
// Owner and staff use Supabase Auth. Member operations use the HttpOnly session cookie.
let memberSession = false;
let client, project;
let switchingSite = false;
function reloadSite() {
  if (switchingSite) return;
  switchingSite = true;
  clearWorkspace();
  document.body.replaceChildren();
  location.replace('/');
}
async function readSite() {
  const response = await fetch('/api/gym', { cache: 'no-store', signal: AbortSignal.timeout(12000) });
  const data = await response.json();
  if (
    data.code === 'PAUSED' ||
    data.code === 'SETUP' ||
    (project && (project.ref !== data.ref || project.gymName !== data.gymName || project.key !== data.key))
  ) {
    reloadSite();
    return null;
  }
  if (!response.ok || data.state !== 'active') throw Error('Could not open this gym.');
  return data;
}
let maySetUp = false;
const returnUrl = location.origin + location.pathname;
let authEmail = '',
  userId = '',
  saving = false,
  refreshing = false,
  sessionEpoch = 0;
let recoveryMode = location.hash.includes('type=recovery');
let authMode = 'signin';

function errorText(e) {
  const messages = {
    PGRST202: 'Database setup is missing. Run this gym’s install.sql in the Supabase SQL Editor, then retry.',
    22001: 'One of the values is too long. Shorten it and try again.',
    '22P02': 'Check the code or number you entered.',
    23503: 'The selected record is no longer available. Refresh and try again.',
    23514: 'Check the amounts, dates and limits you entered.',
    23502: 'Complete the required fields.',
    23505: 'That record already exists. Refresh to review it.',
    P0002: 'This record is no longer available. Refresh to see the latest data.',
  };
  if (e.code === '23505' && e.message.includes('one_open_visit'))
    return 'Check out the existing visit first.';
  if (e.code === '23505' && e.message.includes('one_pending_request'))
    return 'This member already has a pending request.';
  if (/fetch|abort|network|timeout/i.test(e.message))
    return 'Connection interrupted. Refresh to verify the latest records before retrying.';
  return messages[e.code] || e.message || 'Something went wrong. Refresh and try again.';
}
async function rpc(action, payload = {}, revision = null, memberMode = memberSession) {
  const headers = { 'Content-Type': 'application/json', 'X-Repflow-Project': project.ref };
  if (!memberMode) {
    const {
      data: { session },
      error,
    } = await client.auth.getSession();
    if (error) throw error;
    if (!session) throw Error('Please sign in again.');
    headers.Authorization = 'Bearer ' + session.access_token;
  }
  const response = await fetch('/api/gym', {
    method: 'POST',
    cache: 'no-store',
    credentials: 'same-origin',
    signal: AbortSignal.timeout(30000),
    headers,
    body: JSON.stringify({
      action,
      payload,
      expected_revision: revision,
      portal: memberMode ? 'member' : 'staff',
      memberContext: memberMode ? SELF : null,
    }),
  });
  const data = await response.json();
  if (!response.ok) {
    if (['PAUSED', 'SETUP', 'CHANGED', 'MEMBER_CHANGED'].includes(data.code)) reloadSite();
    if (data.code === 'MEMBER_SESSION' && memberMode) {
      signedOut();
      showAccount('member', data.message, true);
    }
    throw data;
  }
  if (!data) throw Error('No response from the gym database.');
  return data;
}
function requireCurrentDatabase(data) {
  if (data.version !== 5)
    throw Error(
      'This app needs RepFlow 5. Run the new install.sql in this gym’s Supabase project and try again.',
    );
}
function openMember(data) {
  requireCurrentDatabase(data);
  if (data.role !== 'member' || !data.self) throw Error('Member sign-in failed.');
  clearWorkspace();
  memberSession = true;
  userId = 'member:' + data.self;
  authEmail = '';
  showState(data, true);
  openScannedLink();
}
function showState(data, reset = false) {
  requireCurrentDatabase(data);
  if (data.role === 'new') {
    maySetUp = data.canSetup === true;
    db = null;
    SELF = null;
    closeModal();
    showAccount('setup');
    return;
  }
  if (!data.gym || !['owner', 'staff', 'member'].includes(data.role)) throw Error('Unexpected gym response.');
  if (!db || db.gym.id !== data.gym.id || role !== data.role) reset = true;
  db = data;
  role = data.role;
  SELF = data.self;
  today = data.today;
  if (role !== 'member') pendingGymScan = '';
  if (role === 'staff') navs.staff = staffNavigation();
  if (role !== 'staff') refreshReminders();
  if (reset || !navItems().some(([n]) => n === page)) {
    page = 'Dashboard';
    tab = query = filter = '';
    pageNum = 0;
    attDate = today;
    attRange = 'Daily';
  }
  render();
}
function clearWorkspace() {
  sessionEpoch++;
  closeModal();
  db = null;
  SELF = null;
  page = 'Dashboard';
  role = 'member';
  document.body.classList.remove('openNav', 'mini', 'expand');
  $('#app').replaceChildren();
  $('#toast').className = '';
}
function signedOut(msg = '') {
  memberSession = false;
  clearWorkspace();
  authEmail = userId = '';
  maySetUp = false;
  recoveryMode = false;
  showAccount(pendingGymScan ? 'member' : 'signin', msg);
}
async function signOut() {
  if (memberSession) {
    try {
      await rpc('logout');
      signedOut();
    } catch (error) {
      if (memberSession) toast(errorText(error));
    }
    return;
  }
  const { error } = await client.auth.signOut({ scope: 'local' });
  if (error) {
    toast(error.message);
    return;
  }
  if (userId) signedOut();
}
async function loadDashboard(reset = false) {
  if (refreshing || saving || !userId) return;
  const epoch = sessionEpoch;
  refreshing = true;
  try {
    const data = await rpc('load');
    if (epoch !== sessionEpoch) return;
    closeModal();
    showState(data, reset);
  } catch (e) {
    if (epoch !== sessionEpoch) return;
    clearWorkspace();
    showAccount('retry', errorText(e), true);
  } finally {
    refreshing = false;
  }
}
// Mutations never change the in-memory records before PostgreSQL commits.
async function commit(action, payload, message, after) {
  if (!db || saving) return;
  if (refreshing) {
    toast('Refreshing data. Try again in a moment.');
    return;
  }
  const epoch = sessionEpoch,
    revision = db.gym.revision;
  saving = true;
  document.body.classList.add('saving');
  if (dialog.open) dialog.inert = true;
  try {
    const result = await rpc(action, payload, revision);
    if (epoch !== sessionEpoch) return;
    const token = result.invite;
    delete result.invite;
    closeModal();
    showState(result);
    if (after) after(token, result);
    if (message) toast(message);
  } catch (e) {
    if (epoch !== sessionEpoch) return;
    const msg = errorText(e);
    if (/Records changed|Account access changed|access is disabled/.test(msg)) {
      closeModal();
      saving = false;
      await loadDashboard();
      toast(msg);
    } else if (dialog.open) {
      let box = dialog.querySelector('.error');
      if (!box) {
        box = document.createElement('div');
        box.className = 'error';
        dialog.querySelector('.modalbody').append(box);
      }
      box.textContent = msg;
      box.scrollIntoView({ block: 'nearest' });
    } else toast(msg);
  } finally {
    saving = false;
    dialog.inert = false;
    document.body.classList.remove('saving');
  }
}
async function pollUpdates() {
  if (document.hidden || switchingSite) return;
  if (
    !db ||
    saving ||
    refreshing ||
    dialog.open ||
    document.activeElement?.matches('input,textarea,select')
  ) {
    // Even an idle sign-in screen or open dialog should see a suspension.
    try {
      await readSite();
    } catch {
      /* Check again when the network returns. */
    }
    return;
  }
  const epoch = sessionEpoch,
    previous = db;
  try {
    const change = await rpc('poll', {}, previous.gym.revision);
    if (epoch !== sessionEpoch || db !== previous || saving || refreshing || dialog.open) return;
    if (!change.unchanged) showState(change);
    else if (change.today !== today) await loadDashboard(true);
  } catch (e) {
    if (epoch !== sessionEpoch) return;
    if (e.code === 'P0001' || e.code === 'PGRST301') {
      clearWorkspace();
      showAccount('retry', errorText(e), true);
    } else toast('Could not refresh. Displaying the last loaded records.');
  }
}
function accessButton(record, kind) {
  const linked = record.linked;
  return btn(
    linked ? 'Disconnect login' : 'Invite',
    (linked ? 'disconnect:' : 'invite:') + kind + ':' + record.id,
    linked ? 'User' : 'UserPlus',
  );
}
function inviteUser(kind, id) {
  if (kind !== 'staff') return;
  const target = get(db.staff, id);
  const payload = { [kind]: +id };
  if (target.linked) {
    confirmBox(
      'Disconnect login',
      'Remove ' + target.name + '’s access to this gym? Their records will remain.',
      'Disconnect',
      () => commit('disconnect', payload, 'Login disconnected'),
      true,
    );
    return;
  }
  confirmBox(
    'Invite ' + target.name,
    'Create a one-time code for ' +
      target.email +
      '? It replaces any previous code and expires after 48 hours.',
    'Create code',
    () =>
      commit('invite', payload, '', (token) => {
        modal(
          'Invitation ready',
          note(
            'Share this code privately with ' +
              target.email +
              '. They must use that email to sign up, confirm it and choose Join a gym. No invitation email is sent automatically.',
          ) +
            '<label class="field">One-time code<input id="inviteToken" readonly value="' +
            esc(token) +
            '"></label><div class="footer">' +
            btn('Copy code', 'copyInvite', 'Copy') +
            primary('Done', 'close', 'Check') +
            '</div>',
        );
      }),
  );
}
async function copyInvite() {
  const input = $('#inviteToken');
  input.select();
  try {
    await navigator.clipboard.writeText(input.value);
    dialog.querySelector('[data-do="copyInvite"]').textContent = 'Copied';
  } catch {
    input.focus();
    input.select();
    toast('Copy the selected code.');
  }
}
function password() {
  form(
    'Change password',
    [
      ['old', 'Current password', 'password', '', 'autocomplete="current-password"', true],
      [
        'next',
        'New password',
        'password',
        '',
        'minlength="8" autocomplete="new-password" placeholder="At least 8 characters"',
      ],
      ['confirm', 'Confirm password', 'password', '', 'minlength="8" autocomplete="new-password"'],
    ],
    'Update password',
    async (d) => {
      if (d.next !== d.confirm) throw Error('The two new passwords must match.');
      if (d.old === d.next) throw Error('Choose a different password.');
      if (memberSession) {
        if (new TextEncoder().encode(d.next).length > 72)
          throw Error('Use at most 72 bytes in the new password.');
        return commit('password', { old: d.old, next: d.next }, 'Password updated');
      }
      const login = await client.auth.signInWithPassword({ email: authEmail, password: d.old });
      if (login.error) throw login.error;
      const { error } = await client.auth.updateUser({ password: d.next });
      if (error) throw error;
      closeModal();
      toast('Password updated');
    },
  );
}

function showAccount(mode, notice = '', failed = false) {
  authMode = mode;
  const next = (label, name, style = 'link') =>
    '<button type="button" class="' + style + '" data-account="' + name + '">' + label + '</button>';
  const email = ['email', 'Email address', 'email', '', 'autocomplete="email" placeholder="you@example.com"'];
  const pass = [
    'password',
    'Password',
    'password',
    '',
    mode === 'signin'
      ? 'autocomplete="current-password"'
      : 'minlength="8" autocomplete="new-password" placeholder="At least 8 characters"',
  ];
  const signIn = next('Back to sign in', 'signin'),
    back = next('Back', 'setup'),
    logout = next('Sign out', 'logout');
  const modes = {
    signin: [
      'Welcome back',
      'Sign in to ' + project.gymName + '.',
      [email, pass],
      'Sign in',
      'Staff invitation? ' + next('Create account', 'signup'),
    ],
    member: [
      'Member sign in',
      pendingGymScan
        ? 'Sign in to confirm your check-in at ' + project.gymName + '.'
        : 'Use the Member ID provided by ' + project.gymName + '.',
      [
        [
          'memberId',
          'Member ID',
          'text',
          '',
          'maxlength="32" autocomplete="username" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX"',
        ],
        ['password', 'Password', 'password', '', 'autocomplete="current-password" maxlength="72"'],
      ],
      'Sign in',
      'Forgot your login? Ask your gym owner for a new member ID.',
    ],
    signup: [
      'Create account',
      'For invited staff only. Members sign in with the ID provided by the gym.',
      [email, pass],
      'Create account',
      signIn,
    ],
    forgot: [
      'Reset password',
      'Enter your email to receive a password reset link.',
      [email],
      'Send reset link',
      signIn,
    ],
    recovery: [
      'Set a new password',
      'Choose a new password for your Repflow account.',
      [pass, ['confirm', 'Confirm password', 'password', '', 'minlength="8" autocomplete="new-password"']],
      'Save password',
      logout,
    ],
    setup: [
      maySetUp ? 'Welcome, gym owner' : 'Join your gym',
      maySetUp
        ? 'Your owner email is verified. Complete your gym setup.'
        : 'Signed in as ' + authEmail + '. Use the invitation code from your gym.',
      [],
      '',
      logout,
    ],
    createGym: [
      'Set up your gym',
      'Choose the currency and time zone for this gym. You can set individual monthly fees or add optional plans.',
      [
        ['name', 'Gym name', 'text', project.gymName, 'readonly'],
        ['owner', 'Your full name', 'text', '', 'maxlength="100"'],
        [
          'currency',
          'Billing currency',
          [
            ['', 'Select currency'],
            ...[
              'PKR',
              'USD',
              'INR',
              'AED',
              'SAR',
              'GBP',
              'EUR',
              'CAD',
              'AUD',
              'BDT',
              'LKR',
              'NPR',
              'QAR',
              'ZAR',
              'MYR',
              'SGD',
              'PHP',
              'NZD',
              'NGN',
              'KES',
            ],
          ],
          '',
        ],
        [
          'timezone',
          'Gym time zone',
          'text',
          Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
          'list="timezones"',
        ],
      ],
      'Create gym',
      back,
    ],
    accept: [
      'Join a gym',
      'Enter the one-time invitation code for ' + authEmail + '.',
      [['token', 'Invitation code', 'text', '', 'autocomplete="off" maxlength="36"']],
      'Join gym',
      back,
    ],
    retry: ['Connection problem', '', [], 'Try again', logout],
    loading: ['Opening Repflow', 'Loading your account…', [], '', ''],
  };
  const [title, sub, inputs, submit, footer] = modes[mode];
  const actions =
    mode === 'setup'
      ? maySetUp
        ? next('Set up this gym', 'createGym', 'btn primary')
        : next('Join a gym', 'accept', 'btn primary')
      : '';
  const switcher = ['signin', 'member'].includes(mode)
    ? '<div class="loginSwitch" role="group" aria-label="Choose login">' +
      '<button type="button" data-account="signin" aria-pressed="' +
      (mode === 'signin') +
      '">Owner / Staff</button>' +
      '<button type="button" data-account="member" aria-pressed="' +
      (mode === 'member') +
      '">Member</button></div>'
    : '';
  document.title = title + ' · ' + project.gymName;
  const logo =
    '<div class="authBrand"><img src="' + $('link[rel="icon"]').href + '" width="42" alt="">Repflow</div>';
  $('#app').innerHTML =
    '<div class="authLayout"><div class="authPhoto" style="background-image:linear-gradient(180deg,#0a1127a1,transparent 35%,#07122beb),url(' +
    photos.class3 +
    ')">' +
    logo +
    '<div class="authCaption">Gym management<span>.</span><br>Member access<span>.</span></div></div>' +
    '<div class="authMain"><div class="authContent">' +
    logo +
    '<h1>' +
    esc(title) +
    '</h1><p class="note">' +
    esc(sub) +
    '</p>' +
    switcher +
    '<form id="authForm">' +
    fields(inputs) +
    (mode === 'signin' ? next('Forgot password?', 'forgot') : '') +
    '<p id="authStatus" role="status" class="' +
    (failed ? 'error' : 'note') +
    '">' +
    esc(notice) +
    '</p>' +
    actions +
    (submit
      ? '<button type="submit" class="btn primary">' + submit + icon('ChevronRight', 17) + '</button>'
      : '') +
    '</form>' +
    '<div class="authFooter">' +
    footer +
    '</div></div></div></div>';
  if (mode === 'createGym' && Intl.supportedValuesOf) {
    $('#authForm').insertAdjacentHTML(
      'beforeend',
      '<datalist id="timezones">' + options(['UTC', ...Intl.supportedValuesOf('timeZone')]) + '</datalist>',
    );
  }
}
async function openSession(session) {
  if (!session) {
    signedOut();
    return;
  }
  memberSession = false;
  if (userId !== session.user.id) clearWorkspace();
  userId = session.user.id;
  authEmail = session.user.email;
  if (recoveryMode) {
    showAccount('recovery');
    return;
  }
  showAccount('loading');
  await loadDashboard(true);
}
async function handleAccount(e) {
  if (e.target.id !== 'authForm') return;
  e.preventDefault();
  const f = e.target,
    mode = authMode,
    submit = f.querySelector('[type=submit]');
  if (!submit || submit.disabled) return;
  const d = Object.fromEntries(new FormData(f));
  if (d.email) d.email = d.email.trim();
  submit.disabled = true;
  $('#authStatus').textContent = '';
  try {
    if (mode === 'member') {
      openMember(await rpc('login', { memberId: d.memberId.trim(), password: d.password }, null, true));
      return;
    }
    if (mode === 'retry') {
      await loadDashboard(true);
      return;
    }
    if (mode === 'createGym' || mode === 'accept') {
      if (d.token) d.token = d.token.trim();
      const result = await rpc(mode, d);
      showState(result, true);
      return;
    }
    if (mode === 'forgot') {
      const { error } = await client.auth.resetPasswordForEmail(d.email, { redirectTo: returnUrl });
      if (error) throw error;
      showAccount('signin', 'Check your email for a reset link.');
      return;
    }
    if (mode === 'recovery') {
      if (d.password !== d.confirm) throw Error('The passwords must match.');
      const { error } = await client.auth.updateUser({ password: d.password });
      if (error) throw error;
      recoveryMode = false;
      await loadDashboard(true);
      toast('Password updated');
      return;
    }
    const res =
      mode === 'signup'
        ? await client.auth.signUp({ ...d, options: { emailRedirectTo: returnUrl } })
        : await client.auth.signInWithPassword(d);
    if (res.error) throw res.error;
    if (res.data.session) await openSession(res.data.session);
    else showAccount('signin', 'Check your inbox to confirm your email, then sign in.');
  } catch (err) {
    if ($('#authStatus')) {
      $('#authStatus').className = 'error';
      $('#authStatus').textContent = errorText(err);
    }
  } finally {
    submit.disabled = false;
  }
}
document.addEventListener('DOMContentLoaded', async () => {
  Object.assign(baseActions, {
    invite: inviteUser,
    disconnect: inviteUser,
    copyInvite,
    memberLogin: showMemberId,
    copyMemberId,
    reissueMember,
  });
  document.addEventListener('submit', handleAccount);
  document.addEventListener('click', (e) => {
    const key = e.target.closest('[data-account]')?.dataset.account;
    if (!key || $('#authForm [type=submit]')?.disabled) return;
    if (key === 'logout') signOut();
    else {
      if (key === 'signin') pendingGymScan = '';
      showAccount(key);
    }
  });
  try {
    project = await readSite();
    if (!project) return;
    client = window.supabase.createClient(project.url, project.key);
  } catch {
    if (!switchingSite)
      $('#app').innerHTML =
        '<div class="authMain"><div class="authContent"><h1>Unable to open this gym</h1><p>Check your connection and try again. If this continues, ask the gym to check its /api/gym deployment.</p><a href="/">Try again</a></div></div>';
    return;
  }
  showAccount('loading');
  client.auth.onAuthStateChange((event, session) => {
    if (memberSession) return;
    if (event === 'SIGNED_OUT') signedOut();
    if (event === 'PASSWORD_RECOVERY') {
      recoveryMode = true;
      setTimeout(() => openSession(session), 0);
    }
    if (event === 'SIGNED_IN' && userId && session?.user.id !== userId)
      setTimeout(() => openSession(session), 0);
  });
  try {
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    if (!data.session && project.memberSession && !recoveryMode) {
      const state = await rpc('load', {}, null, true);
      openMember(state);
    } else await openSession(data.session);
  } catch (e) {
    if (e.code !== 'MEMBER_SESSION') showAccount('signin', errorText(e), true);
  }
  setInterval(pollUpdates, 45000);
  document.addEventListener('visibilitychange', pollUpdates);
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) pollUpdates();
  });
});
