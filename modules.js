'use strict';
const planOptions = () =>
  db.plans.filter((p) => p.active).map((p) => [p.id, p.name + ' · ' + money(p.price)]);
const choices = (values, name = 'All statuses') =>
  select('filter', [['', name], ...values], filter, 'Filter by status');
const matchMember = (id) =>
  !query ||
  [memberText(member(id)), member(id)?.loginId, formatMemberId(member(id)?.loginId), member(id)?.phone]
    .join(' ')
    .toLowerCase()
    .includes(query.toLowerCase());
const matchState = (m) =>
  !filter ||
  filter === status(m) ||
  (filter === 'All active' && active(m)) ||
  (filter === 'New this month' && m.joined >= month(0)) ||
  (filter === 'Monthly fee' && isMonthly(m)) ||
  (filter === 'Plan' && !isMonthly(m)) ||
  (filter === 'Inactive' && m.state === 'Cancelled');
function members() {
  const list = db.members.filter((m) => matchState(m) && matchMember(m.id));
  return (
    header('Members', primary('Add member', 'editMember')) +
    facts([
      ['Total members', count(db.members.length), 'Users', 'members:'],
      ['Active members', count(db.members.filter(active).length), 'BadgeCheck', 'members:All active'],
      [
        'Expiring soon',
        count(db.members.filter((m) => status(m) === 'Expiring soon').length),
        'Clock',
        'members:Expiring soon',
      ],
      [
        'Expired',
        count(db.members.filter((m) => status(m) === 'Expired').length),
        'CircleAlert',
        'members:Expired',
      ],
    ]) +
    card(
      toolsRow(
        'Member directory',
        choices([
          'All active',
          'Monthly fee',
          'Plan',
          'Active',
          'Expiring soon',
          'Expired',
          'Inactive',
          'Cancelled',
          'New this month',
        ]),
        'Search members',
      ) +
        dataTable(['Member', 'Billing', 'Status', 'Next fee / expiry', 'Phone', ''], list, (m) => [
          personLink(m.id, m.loginId ? 'ID ending ' + m.loginId.slice(-4) : '#' + m.id),
          esc(billingLabel(m)),
          pill(status(m)),
          billingDate(m),
          esc(m.phone),
          group(link('View', 'profile:' + m.id) + ib('Edit member', 'Pencil', 'editMember:' + m.id)),
        ]),
    )
  );
}
const paymentMethods = () => (can('Payments') ? ['Pending', 'Cash', 'Online'] : ['Pending']);
const monthlyAmountField = (rate = '') => [
  'monthly_fee',
  'Monthly fee (' + currency() + ')',
  'number',
  rate,
  'min=".01" max="9999999999.99" step=".01" placeholder="Enter agreed fee"',
];
const firstDueField = () => ['first_due', 'First fee due', 'date', today, 'min="' + today + '"'];
function displayField(input, visible) {
  input.disabled = !visible;
  input.closest('label').style.display = visible ? '' : 'none';
}
function editMember(id) {
  const m = member(id) || {},
    creating = !m.id;
  const createBilling = [
    [
      'billing',
      'Billing type',
      [['monthly', 'Individual monthly fee'], ...(planOptions().length ? [['plan', 'Membership plan']] : [])],
      'monthly',
    ],
    monthlyAmountField(),
    ['plan', 'Membership plan', planOptions()],
    ['joined', 'Start date', 'date', today, 'max="' + today + '"'],
    firstDueField(),
    ['fee', 'First payment', paymentMethods()],
    '<div id="billingHint"></div>',
  ];
  const list = [
    ['name', 'Full name', 'text', m.name, 'maxlength="60"'],
    ['phone', 'Phone number', 'tel', m.phone],
    ...(owner()
      ? [
          ...(creating && isAdmin()
            ? [note('A private member ID is generated when you save. No email is required.')]
            : []),
          ...(creating
            ? createBilling
            : [
                ['state', 'Account status', ['Active', 'Inactive', 'Cancelled'], m.state],
                ...(isMonthly(m)
                  ? [
                      monthlyAmountField(m.monthly_fee),
                      note(
                        'Rate changes apply to future fees. Inactive or cancelled accounts stop accruing new fees.',
                      ),
                    ]
                  : []),
              ]),
        ]
      : []),
    ['goal', 'Fitness goal', 'text', m.goal, 'optional', true],
    ['photo', 'Profile photo', 'photo'],
  ];
  if (creating) list.push(['ref', 'Referral code (optional)', 'text', '', 'optional', true]);
  form(
    creating ? 'Add member' : 'Edit profile',
    list,
    creating ? 'Add member' : 'Save changes',
    (d) => {
      query = filter = '';
      pageNum = 0;
      return commit(
        owner() ? 'member' : 'profile',
        { ...d, id },
        creating ? 'Member added' : 'Profile updated',
        creating && isAdmin() ? (_, result) => showMemberId(result.addedMember) : null,
      );
    },
    '',
    creating,
  );
  if (creating) {
    const f = $('#editor'),
      e = f.elements;
    const sync = () => {
      const monthly = e.billing.value === 'monthly',
        future = monthly && e.first_due.value > today;
      displayField(e.plan, !monthly);
      displayField(e.monthly_fee, monthly);
      displayField(e.first_due, monthly);
      displayField(e.fee, !future);
      $('#billingHint').innerHTML = note(
        monthly
          ? 'This rate is specific to this member. ' +
              (future
                ? 'The first fee will appear as pending on the chosen date.'
                : 'Select Cash or Online only for money already received.') +
              (!planOptions().length ? ' You can add optional plans under Memberships.' : '')
          : 'The selected plan sets the price and expiry date.',
      );
    };
    f.onchange = sync;
    sync();
  }
}
function historyFor(m) {
  const rows = related(db.changes, m.id);
  return table(
    ['Date', 'Billing', 'Action', 'Expires'],
    (rows.length ? rows : [{ date: m.joined, plan: m.plan, action: 'Joined', expires: m.expires }]).map(
      (x) => [displayDate(x.date), esc(billingLabel(x)), esc(x.action), displayDate(x.expires)],
    ),
  );
}
const progressView = (id) =>
  table(
    ['Recorded', 'Weight', 'Squat', 'Notes'],
    latest(related(db.metrics, id)).map((x) => [
      displayDate(x.date),
      x.weight + ' lb',
      x.squat + ' lb',
      esc(x.note),
    ]),
    'No measurements recorded yet',
  );
function logProgress(id) {
  const last = latest(related(db.metrics, id))[0];
  form(
    'Log progress',
    [
      ['date', 'Date', 'date', today, 'max="' + today + '"', true],
      ['weight', 'Body weight (lb)', 'number', last?.weight, 'min="1" step="0.1"'],
      ['squat', 'Best squat (lb)', 'number', last?.squat || 0],
      ['note', 'Workout notes', 'textarea', '', 'optional'],
    ],
    'Save progress',
    (d) => {
      return commit(
        'metric',
        { ...d, member: +id },
        'Progress saved',
        owner() ? () => profile(id, 'Progress') : null,
      );
    },
  );
}
function showMemberId(id) {
  const m = member(id);
  if (!m?.loginId || !isAdmin()) return;
  modal(
    'Member login',
    '<div class="memberTicket"><div>' +
      person(m, billingLabel(m), 46) +
      '</div>' +
      '<label class="field">Member ID<input id="issuedId" value="' +
      esc(formatMemberId(m.loginId)) +
      '" readonly></label>' +
      (m.starter ? '<p>Starting password <strong>0000</strong></p>' : '<p>Personal password set</p>') +
      note(
        'Share this ID privately. Select Member on the sign-in page. A password can be changed under My profile.',
      ) +
      '<div class="footer">' +
      btn('Reissue ID', 'reissueMember:' + m.id, 'RefreshCw') +
      primary('Copy ID', 'copyMemberId', 'Copy') +
      '</div></div>',
  );
}
async function copyMemberId() {
  const input = $('#issuedId');
  if (!input) return;
  try {
    await navigator.clipboard.writeText(input.value);
    toast('Member ID copied');
  } catch {
    input.focus();
    input.select();
    toast('Copy the selected ID.');
  }
}
function reissueMember(id) {
  const m = member(id);
  if (!m || !isAdmin()) return;
  confirmBox(
    'Reissue member login',
    'Confirm ' +
      m.name +
      '’s identity first. This replaces the current ID, signs the member out and resets their password to 0000. Payments and attendance will stay in place.',
    'Reissue ID',
    () => commit('reissueMember', { member: +id }, '', () => showMemberId(id)),
    true,
  );
}
function profileInfo(m) {
  return (
    '<div class="profileTop">' +
    person(m, 'Record #' + m.id + ' · ' + billingLabel(m), 55) +
    pill(status(m)) +
    '</div>'
  );
}
function profile(id, t = 'Overview') {
  if (!can('Members') || !member(id)) return;
  const m = member(id);
  const list = [
    'Overview',
    'Membership',
    ...(can('Attendance') ? ['Attendance'] : []),
    ...(can('Payments') ? ['Payments'] : []),
    'Progress',
    ...(can('Rewards') ? ['Rewards'] : []),
  ];
  if (!list.includes(t)) t = 'Overview';
  const actions = group(
    btn('Edit', 'editMember:' + id, 'Pencil') +
      (isAdmin() ? btn('Message', 'compose:' + id, 'Mail') : '') +
      btn('Manage billing', 'managePlan:' + id, 'IdCard') +
      btn('QR pass', 'qr:' + id, 'QrCode') +
      (isAdmin()
        ? btn('Member login', 'memberLogin:' + id, 'KeyRound') +
          ib('Archive member', 'Trash2', 'deleteMember:' + id)
        : ''),
  );
  let body =
    details([
      ...(m.loginId ? [['Member ID', formatMemberId(m.loginId)]] : []),
      ['Phone', m.phone],
      ['Member since', displayDate(m.joined)],
      [isMonthly(m) ? 'Next fee due' : 'Expires', billingDate(m)],
      ['Fitness goal', m.goal],
      ...(can('Payments') ? [['Outstanding balance', money(sum(due(id)))]] : []),
    ]) + actions;
  if (t === 'Membership')
    body =
      historyFor(m) +
      '<div class="footer">' +
      primary('Manage billing', 'managePlan:' + id, 'IdCard') +
      '</div>';
  if (t === 'Attendance')
    body =
      weekBars(id) +
      table(
        ['Day', 'Check-in', 'Check-out'],
        visits(id).map((v) => [displayDate(v.date), timeLabel(v.start), timeLabel(v.end)]),
      );
  if (t === 'Payments')
    body =
      table(
        ['Date', 'Fee', 'Amount', 'Status', ''],
        latest(related(db.payments, id)).map((x) => [
          displayDate(x.date),
          esc(x.label),
          money(x.amount),
          pill(x.status),
          link('View', 'receipt:' + x.id),
        ]),
      ) +
      '<div class="footer">' +
      primary('Record payment', 'payment::' + id) +
      '</div>';
  if (t === 'Progress')
    body =
      progressView(id) + '<div class="footer">' + primary('Log progress', 'logProgress:' + id) + '</div>';
  if (t === 'Rewards')
    body =
      details([
        ['Points', count(balance(id))],
        ['Referral code', m.code],
      ]) +
      pointHistory(id) +
      group(btn('Award points', 'givePoints:' + id, 'Plus') + btn('New code', 'newCode:' + id, 'RefreshCw'));
  modal(
    'Member profile',
    profileInfo(m) +
      '<div class="tabs">' +
      list.map((n) => btn(n, 'profile:' + id + ':' + n, '', n === t ? 'selected' : '')).join('') +
      '</div>' +
      body,
    true,
  );
}
function myProfile() {
  const m = selfMember();
  return (
    header(
      'My profile',
      btn('Change password', 'password', 'KeyRound') +
        primary('Edit profile', 'editMember:' + SELF, 'Pencil'),
    ) +
    card(
      profileInfo(m) +
        details([
          ['Phone', m.phone],
          ['Member since', displayDate(m.joined)],
          ['Fitness goal', m.goal],
          ['Gym', db.gym.name],
          ['Member ID', formatMemberId(m.loginId)],
        ]),
    ) +
    section(
      'Gym contact',
      details([
        ['Address', db.gym.address],
        ['Phone', db.gym.phone],
        ['Email', db.gym.email],
      ]),
    )
  );
}
function progressPage() {
  const latestLog = latest(related(db.metrics, SELF))[0];
  return (
    header('My progress', primary('Log progress', 'logProgress:' + SELF)) +
    facts([
      ['Weight', latestLog ? latestLog.weight + ' lb' : '—', 'HeartPulse'],
      [
        'Best squat',
        latestLog ? Math.max(...related(db.metrics, SELF).map((x) => x.squat)) + ' lb' : '—',
        'Dumbbell',
      ],
      ['Workouts this month', workout(SELF).month, 'Activity'],
    ]) +
    section('Training log', progressView(SELF))
  );
}
function planCards() {
  return grid(
    db.plans
      .filter((p) => owner() || p.active)
      .map(
        (p) =>
          '<section class="panel plan"><div class="profileTop"><h2>' +
          esc(p.name) +
          '</h2>' +
          (owner() ? pill(p.active ? 'Active' : 'Inactive') : '') +
          '</div><div><span class="price">' +
          money(p.price) +
          '</span><small> / ' +
          p.months +
          ' mo</small></div>' +
          note(p.description) +
          '<small>' +
          p.discount +
          '% renewal discount</small>' +
          group(
            owner()
              ? btn('Edit plan', 'plan:' + p.id, 'Pencil') +
                  (p.active ? link('Assign', 'assign:' + p.id) : '')
              : btn(p.id == selfMember().plan ? 'Renew' : 'Request plan', 'requestPlan:' + p.id, 'IdCard'),
          ) +
          '</section>',
      )
      .join(''),
    db.plans.length === 4 ? 4 : 3,
  );
}
function requestList() {
  const rows = db.requests.filter((r) => !owner() || r.status === 'Pending');
  if (!rows.length) return '';
  return section(
    'Membership requests',
    table(
      ['Date', ...(owner() ? ['Member'] : []), 'Plan', 'Action', 'Fee', 'Status'],
      rows.map((r) => [
        displayDate(r.date),
        ...(owner() ? [personLink(r.member)] : []),
        esc(plan(r.plan)?.name),
        esc(r.mode),
        money(r.amount),
        owner()
          ? group(
              link('Approve', 'review:' + r.id + ':Approved') +
                link('Reject', 'review:' + r.id + ':Rejected'),
            )
          : pill(r.status),
      ]),
    ),
  );
}
function review(id, status) {
  const r = get(db.requests, id);
  confirmBox(
    status === 'Approved' ? 'Approve membership' : 'Reject request',
    member(r.member).name +
      ' · ' +
      plan(r.plan).name +
      ' · ' +
      money(r.amount) +
      (status === 'Approved' ? ' · Approval updates access and records any fee as pending.' : ''),
    status === 'Approved' ? 'Approve' : 'Reject',
    () => commit('review', { id, status }, 'Request ' + status.toLowerCase()),
  );
}
function memberships() {
  if (!owner()) {
    const m = selfMember();
    if (isMonthly(m))
      return (
        header('My billing', btn('View payments', 'go:Payments', 'Wallet')) +
        card(
          profileInfo(m) +
            details([
              ['Monthly fee', money(m.monthly_fee)],
              ['Next fee due', nextBill(m)],
              ['Unpaid balance', money(sum(due(m.id)))],
              ['Member since', displayDate(m.joined)],
            ]) +
            note(
              'Your gym sets your individual monthly fee. No package renewal is required. Contact your gym to change your rate.',
            ),
        ) +
        requestList() +
        section('Billing history', historyFor(m))
      );
    return (
      header(
        'My membership',
        plan(m.plan).active ? primary('Renew membership', 'requestPlan:' + m.plan, 'RefreshCw') : '',
      ) +
      card(
        profileInfo(m) +
          details([
            ['Expiry date', displayDate(m.expires)],
            ['Remaining days', String(Math.max(days(m.expires), 0))],
            ['Renewal discount', plan(m.plan).discount + '%'],
            ['Current fee', money(plan(m.plan).price)],
          ]),
      ) +
      (planOptions().length
        ? '<h2>Available plans</h2>' + planCards()
        : note('Contact your gym to arrange your next billing period.')) +
      requestList() +
      section('Membership history', historyFor(m))
    );
  }
  return (
    header('Memberships', btn('Manage billing', 'managePlan', 'UserCog') + primary('Create plan', 'plan')) +
    requestList() +
    (db.plans.length
      ? planCards()
      : card(
          note(
            'Individual monthly fees are available when adding a member. Create a plan only if you also sell fixed-term memberships.',
          ),
        )) +
    tabs(['Monthly fees', 'Expiring soon', 'Expired', 'History']) +
    (!tab || tab === 'Monthly fees' ? monthlyDirectory() : '') +
    (!tab || tab === 'Monthly fees'
      ? ''
      : tab === 'History'
        ? card(
            dataTable(['Member', 'Billing', 'Action', 'Date', 'Expires'], db.changes, (x) => [
              personLink(x.member),
              esc(billingLabel(x)),
              esc(x.action),
              displayDate(x.date),
              displayDate(x.expires),
            ]),
          )
        : card(
            dataTable(
              ['Member', 'Plan', 'Expiry date', 'Status', ''],
              db.members
                .filter((m) => status(m) === (tab || 'Expiring soon'))
                .sort((a, b) => a.expires.localeCompare(b.expires)),
              (m) => [
                personLink(m.id),
                esc(plan(m.plan)?.name),
                displayDate(m.expires),
                pill(status(m)),
                group(
                  link('Renew', 'managePlan:' + m.id) +
                    (isAdmin() ? ib('Send reminder', 'Bell', 'compose:' + m.id + ':1') : ''),
                ),
              ],
            ),
          ))
  );
}
function monthlyDirectory() {
  const rows = db.members
    .filter((m) => isMonthly(m) && matchMember(m.id))
    .sort((a, b) => a.next_due.localeCompare(b.next_due));
  return card(
    toolsRow('Individual monthly fees', '', 'Search members') +
      dataTable(
        ['Member', 'Monthly fee', 'Next due', 'Status', ...(can('Payments') ? ['Unpaid fees'] : []), ''],
        rows,
        (m) => [
          personLink(m.id),
          money(m.monthly_fee),
          nextBill(m),
          pill(status(m)),
          ...(can('Payments') ? [money(sum(due(m.id).filter((x) => x.monthly_due)))] : []),
          group(
            link('Edit rate', 'managePlan:' + m.id) +
              (can('Payments') ? link('Payments', 'profile:' + m.id + ':Payments') : ''),
          ),
        ],
        'No members with individual monthly fees.',
      ),
  );
}
function editPlan(id) {
  const p = plan(id) || { active: true };
  form(
    id ? 'Edit plan' : 'Create plan',
    [
      ['name', 'Plan name', 'text', p.name],
      [
        'months',
        'Duration',
        [
          [1, 'Monthly'],
          [3, 'Quarterly'],
          [6, 'Half-yearly'],
          [12, 'Yearly'],
        ],
        p.months,
      ],
      ['price', 'Price (' + currency() + ')', 'number', p.price, 'min=".01" step=".01"'],
      ['discount', 'Renewal discount (%)', 'number', p.discount || 0, 'min="0" max="100"'],
      ['description', 'Benefits', 'textarea', p.description],
      ['active', 'Available for sign-up', 'check', p.active],
    ],
    'Save plan',
    (d) => {
      return commit('plan', { ...d, id }, 'Plan saved');
    },
  );
}
function managePlan(id, pid) {
  const m = member(id);
  const choicesFor = (who) => [
    ['Monthly', isMonthly(who) ? 'Change monthly fee' : 'Switch to monthly fee'],
    ...(planOptions().length ? [['Assign', 'Assign a plan']] : []),
    ...(!isMonthly(who)
      ? [...(planOptions().length ? [['Renew', 'Renew plan']] : []), ['Extend', 'Extend plan']]
      : []),
    ['Activate', 'Activate'],
    ['Deactivate', 'Deactivate'],
    ['Cancel', 'Cancel'],
  ];
  const defaultMode = (who) =>
    pid ? 'Assign' : isMonthly(who) || !planOptions().length ? 'Monthly' : 'Renew';
  form(
    'Manage billing',
    [
      memberField(id),
      ['mode', 'Action', choicesFor(m), defaultMode(m), '', true],
      monthlyAmountField(m?.monthly_fee ?? ''),
      firstDueField(),
      ['plan', 'Plan', planOptions(), pid || m?.plan],
      ['method', 'Payment', paymentMethods()],
      ['extension', 'Days to add', 'number', 30, 'min="1" max="3650"'],
      '<div id="estimate"></div>',
    ],
    'Apply changes',
    (d) => {
      if (!plan(d.plan) && ['Assign', 'Renew'].includes(d.mode)) throw Error('Select an available plan.');
      return commit('membership', d, 'Billing updated');
    },
  );
  const f = $('#editor'),
    e = f.elements;
  let last = null;
  function sync() {
    const who = db.members.find(
      (m) =>
        memberText(m) === e.member.value ||
        m.id == e.member.value ||
        m.name.toLowerCase() === e.member.value.trim().toLowerCase(),
    );
    if (last !== who?.id) {
      e.mode.innerHTML = options(choicesFor(who), defaultMode(who));
      e.monthly_fee.value = who?.monthly_fee ?? '';
      if (!pid && plan(who?.plan)?.active) e.plan.value = who.plan;
      e.first_due.value = who?.expires >= today ? shift(1, who.expires) : today;
      last = who?.id;
    }
    const mode = e.mode.value,
      monthly = mode === 'Monthly',
      switches = monthly && !isMonthly(who);
    const p = plan(e.plan.value),
      bill = ['Renew', 'Assign'].includes(mode);
    displayField(e.monthly_fee, monthly);
    displayField(e.first_due, !!switches);
    displayField(e.method, bill || (switches && e.first_due.value === today));
    displayField(e.plan, bill);
    displayField(e.extension, mode === 'Extend');
    let hint = '';
    if (who && monthly)
      hint = switches
        ? 'This replaces the plan immediately. Select the first due date to avoid billing twice for a paid period.'
        : 'New rate starts with the next fee. Previously issued charges keep their original amounts.';
    if (who && bill && p)
      hint =
        'Fee due · ' +
        money(p.price * (1 - (mode === 'Renew' ? p.discount : 0) / 100)) +
        (isMonthly(who) ? '. Assigning a plan stops future monthly fees.' : '');
    if (who && isMonthly(who) && ['Deactivate', 'Cancel'].includes(mode))
      hint = 'Future monthly charges stop. Existing balances remain.';
    $('#estimate').innerHTML = hint ? note(hint) : '';
  }
  f.onchange = sync;
  e.member.oninput = sync;
  sync();
}
function requestPlan(id) {
  if (isMonthly(selfMember())) return toast('Contact your gym about switching to a plan.');
  const m = selfMember(),
    p = plan(id),
    renew = m.plan == id;
  if (db.requests.some((r) => r.status === 'Pending'))
    return toast('A membership request is already pending.');
  if (!p?.active) return toast('Select an available plan below.');
  const eligible = related(db.claims, SELF).filter((x) => !x.used && x.expires >= today);
  const fee = (x) => {
    const base = p.price * (1 - (renew ? p.discount : 0) / 100),
      voucher = get(eligible, x);
    return Math.max(
      0,
      base - (voucher ? (voucher.kind === 'Fixed' ? voucher.value : (base * voucher.value) / 100) : 0),
    );
  };
  form(
    renew ? 'Renew membership' : 'Request ' + p.name,
    [
      [
        'voucher',
        'Redeemed discount',
        [['none', 'No coupon'], ...eligible.map((c) => [c.id, c.code + ' · ' + discountLabel(c)])],
        'none',
        '',
        true,
      ],
      '<div id="estimate"></div>',
      note(
        'The gym reviews your request before changing your plan or adding a fee. Pay the gym directly after approval.',
      ),
    ],
    renew ? 'Confirm renewal' : 'Confirm request',
    (d) => {
      return commit(
        'request',
        { plan: p.id, claim: get(eligible, d.voucher)?.id },
        'Membership request sent for review.',
      );
    },
    note(
      p.name +
        ' · ' +
        p.months +
        ' months · ' +
        money(p.price) +
        (renew ? ' · ' + p.discount + '% renewal discount' : ''),
    ),
  );
  const el = $('#editor').elements.voucher;
  el.onchange = () => ($('#estimate').innerHTML = '<h3>Amount due · ' + money(fee(el.value)) + '</h3>');
  el.onchange();
}
function getAttendance() {
  const start =
    attRange === 'Monthly' ? month(0, attDate) : attRange === 'Weekly' ? shift(-6, attDate) : attDate;
  const end = attRange === 'Monthly' ? shift(-1, month(1, attDate)) : attDate;
  return db.visits
    .filter((x) => (owner() ? matchMember(x.member) : x.member === SELF) && x.date >= start && x.date <= end)
    .sort(byDate);
}
function attendance() {
  const list = getAttendance(),
    w = workout(SELF),
    stats = owner()
      ? [
          ['Check-ins', count(list.length), 'ScanLine'],
          ['Unique members', count(new Set(list.map((v) => v.member)).size), 'Users'],
          ['Still checked in', count(list.filter((x) => !x.end).length), 'Clock'],
        ]
      : [
          ['Last 7 days', w.week + ' days', 'CalendarCheck'],
          ['This month', w.month + ' days', 'Dumbbell'],
          ['Current streak', w.streak + ' days', 'Flame'],
        ];
  const controls =
    select('attRange', ['Daily', 'Weekly', 'Monthly'], attRange, 'Date range') +
    '<input id="attDate" type="date" aria-label="Attendance date" max="' +
    today +
    '" value="' +
    attDate +
    '">';
  const records = dataTable(
    [...(owner() ? ['Member'] : []), 'Date', 'Check-in', 'Check-out', 'Status', ...(owner() ? [''] : [])],
    list,
    (v) => [
      ...(owner() ? [personLink(v.member)] : []),
      displayDate(v.date),
      timeLabel(v.start),
      timeLabel(v.end),
      pill(v.end ? 'Checked out' : 'Checked in'),
      ...(owner() ? [v.end ? '' : link('Check out', 'checkout:' + v.id)] : []),
    ],
  );
  return (
    header(
      'Attendance',
      owner()
        ? btn('Scan QR', 'scan', 'ScanLine') + primary('Check in', 'checkin', 'LogIn')
        : primary('My QR code', 'qr', 'QrCode'),
    ) +
    facts(stats) +
    (!owner() ? section('Last seven days', weekBars(SELF)) : '') +
    card(
      toolsRow(
        'Attendance log',
        controls + (owner() ? ib('Export attendance', 'Download', 'exportVisits') : ''),
        owner() ? 'Search members' : '',
      ) + records,
    )
  );
}
function qr(id = SELF) {
  if (!db.gym.allowQR) return toast('QR check-in is disabled in gym settings.');
  const m = member(id),
    qr = new QRCode(0, 1);
  qr.addData('REPFLOW-' + m.id);
  qr.make();
  const n = qr.getModuleCount();
  let squares = '';
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) if (qr.isDark(i, j)) squares += 'M' + j + ' ' + i + 'h1v1h-1Z';
  const visit = visits(id).find((x) => x.date === today && !x.end);
  modal(
    'Member pass',
    '<div class="center"><div class="qr"><svg viewBox="-3 -3 ' +
      (n + 6) +
      ' ' +
      (n + 6) +
      '" shape-rendering="crispEdges"><path d="' +
      squares +
      '"/></svg></div><h3>' +
      esc(m.name) +
      '</h3>' +
      note('REPFLOW-' + m.id + ' · ' + status(m)) +
      note('Present this QR code at the front desk.') +
      (can('Attendance')
        ? primary(
            visit ? 'Check out' : 'Check in',
            visit ? 'checkout:' + visit.id : 'visit:' + m.id,
            'ScanLine',
          )
        : '') +
      '</div>',
  );
}
function startVisit(id, start = clock()) {
  const m = member(id);
  if (!m || (!active(m) && !(m.state === 'Active' && days(today, m.expires) <= db.gym.grace)))
    return 'An active membership is required.';
  if (visits(id).some((v) => v.date === today && !v.end)) return 'Already checked in today. Check out first.';
  commit('checkin', { member: m.id, time: start }, m.name + ' checked in');
}
function scan() {
  if (!db.gym.allowQR) return toast('QR check-in is disabled in gym settings.');
  form(
    'Scan QR code',
    [
      ['code', 'Member QR code', 'text', '', 'placeholder="REPFLOW-1001" autofocus', true],
      note('Use a USB QR reader or enter the code shown on a member pass.'),
    ],
    'Check in',
    (d) => {
      const error = startVisit(d.code.toUpperCase().replace('REPFLOW-', ''));
      if (error) throw Error(error);
    },
  );
}
function checkin() {
  form(
    'Manual check-in',
    [memberField(), ['time', 'Check-in time', 'time', clock(), ' ', true]],
    'Check in',
    (d) => {
      const error = startVisit(d.member, d.time);
      if (error) throw Error(error);
    },
  );
}
function checkout(id) {
  const v = get(db.visits, id);
  form(
    'Check out',
    [
      [
        'time',
        'Check-out time',
        'time',
        clock() > v.start ? clock() : v.start,
        'min="' + v.start + '"',
        true,
      ],
    ],
    'Confirm check-out',
    (d) => {
      return commit('checkout', { id, time: d.time }, 'Checked out');
    },
    person(member(v.member), 'Checked in at ' + timeLabel(v.start)),
  );
}

const payList = () =>
  latest(
    db.payments.filter(
      (x) =>
        (owner() ? matchMember(x.member) : x.member === SELF) &&
        (!filter ||
          x.status === filter ||
          (filter === 'Monthly dues' && x.monthly_due && x.status === 'Pending') ||
          (filter === 'All monthly fees' && x.monthly_due)),
    ),
  );
function payments() {
  const list = payList(),
    collected = paid().filter((x) => (owner() ? x.date >= month(0) : x.member === SELF)),
    pending = due(owner() ? 0 : SELF);
  return (
    header(
      'Payments',
      owner() ? btn('Export CSV', 'exportPayments', 'Download') + primary('Record payment', 'payment') : '',
    ) +
    facts([
      [owner() ? 'Collected this month' : 'Total paid', money(sum(collected)), 'Wallet'],
      ['Outstanding dues', money(sum(pending)), 'ReceiptText', 'pending'],
      ['Pending payments', count(pending.length), 'Clock', 'pending'],
    ]) +
    card(
      toolsRow(
        'Transactions',
        choices(['Paid', 'Pending', 'Refunded', 'Monthly dues', 'All monthly fees']),
        owner() ? 'Search members' : '',
      ) +
        dataTable(
          [owner() ? 'Member' : 'Description', 'Date', 'Amount', 'Method', 'Status', ''],
          list,
          (x) => [
            owner() ? personLink(x.member, x.label) : esc(x.label),
            displayDate(x.date),
            money(x.amount),
            esc(x.method),
            pill(x.status),
            group(
              link('View', 'receipt:' + x.id) +
                (x.status === 'Pending'
                  ? link(owner() ? 'Collect' : 'How to pay', 'pay:' + x.id)
                  : ib('Download receipt', 'Download', 'downloadReceipt:' + x.id)),
            ),
          ],
        ),
    )
  );
}
function payment(id, mid) {
  if (!db.members.length) return toast('Add a member before recording a payment.');
  const x = get(db.payments, id) || {};
  form(
    id ? 'Correct payment' : 'Record payment',
    [
      paymentMemberList(mid || x.member),
      ['label', 'Description', 'text', x.label || 'Membership fee', '', true],
      ['amount', 'Amount (' + currency() + ')', 'number', x.amount, 'min="0.01" step="0.01"'],
      ['date', 'Payment date', 'date', x.date || today, 'max="' + today + '"'],
      ['method', 'Payment method', ['Cash', 'Online'], x.method],
      ['status', 'Status', ['Paid', 'Pending'], x.status],
    ],
    'Save payment',
    (d) => {
      return commit('payment', { ...d, id }, 'Payment saved');
    },
  );
}
function receipt(id, saveFile = false) {
  const x = get(db.payments, id),
    m = member(x.member);
  const entries = [
    ['Receipt ID', '#' + id],
    ['Member', m?.name || 'Former member'],
    ...(x.monthly_due ? [['Fee due date', displayDate(x.monthly_due)]] : []),
    [x.status === 'Pending' ? 'Date' : 'Recorded on', displayDate(x.date)],
    ['Payment method', x.method],
    ['Description', x.label],
    ['Status', x.status],
    ['Amount', money(x.amount)],
  ];
  if (saveFile) {
    const html =
      '<!doctype html><meta charset="utf-8"><title>Receipt ' +
      x.id +
      '</title><style>body{font:16px system-ui;margin:8% auto;padding:24px;max-width:540px;color:#15121d}h1{color:#FF7138}p{display:flex;justify-content:space-between;gap:16px;border-bottom:1px solid #eee;padding-bottom:16px}</style><h1>' +
      esc(db.gym.name) +
      '</h1><h2>Payment receipt</h2>' +
      entries.map(([k, v]) => '<p>' + esc(k) + '<b>' + esc(v) + '</b></p>').join('') +
      '<small>Repflow · Payment record</small>';
    download('Receipt-' + id + '.html', new Blob([html], { type: 'text/html;charset=utf-8' }));
    return;
  }
  modal(
    'Payment details',
    '<h2>' +
      esc(db.gym.name) +
      '</h2>' +
      details(entries) +
      group(
        (owner() && !x.monthly_due && x.status !== 'Refunded'
          ? btn('Correct', 'payment:' + id, 'Pencil')
          : '') +
          (owner() && x.status === 'Paid' ? btn('Refund', 'refund:' + id, 'RotateCcw') : '') +
          (x.status === 'Pending'
            ? primary(owner() ? 'Collect payment' : 'How to pay', 'pay:' + id, 'Wallet')
            : primary('Download receipt', 'downloadReceipt:' + id, 'Download')),
      ),
  );
}
function pay(id) {
  const x = get(db.payments, id);
  if (!owner())
    return modal(
      'How to pay',
      pair(x.label, money(x.amount)) +
        note(
          'Please pay ' + db.gym.name + ' directly. Your payment will appear here when the gym confirms it.',
        ) +
        details([
          ['Phone', db.gym.phone],
          ['Email', db.gym.email],
        ]),
    );
  form(
    'Collect payment',
    [
      ['method', 'Payment method', ['Online', 'Cash'], x.method, '', true],
      note('Confirm only after receiving the funds. This entry updates the gym ledger.'),
    ],
    'Mark as paid',
    (d) => commit('collect', { id, method: d.method }, 'Payment recorded', () => receipt(id)),
    pair(x.label, money(x.amount) + ' · ' + (member(x.member)?.name || 'Former member')),
  );
}
function refund(id) {
  const x = get(db.payments, id);
  confirmBox(
    'Record refund',
    'Confirm that ' +
      money(x.amount) +
      ' was returned to ' +
      (member(x.member)?.name || 'the former member') +
      ' outside Repflow.',
    'Record refund',
    () => commit('refund', { id }, 'Refund recorded'),
    true,
  );
}
const ranges = ['This month', 'Last month', 'Last 3 months', 'Last 12 months'];
const datesForReport = () => [
  month([0, -1, -2, -11][ranges.indexOf(reportRange)]),
  reportRange === 'Last month' ? shift(-1, month(0)) : today,
];
const inRange = (x) => {
  const [a, b] = datesForReport();
  return x.date >= a && x.date <= b;
};
const rangeControl = () => select('reportRange', ranges, reportRange, 'Reporting period');
const totals = () => {
  const income = sum(paid().filter(inRange)),
    cost = sum(db.expenses.filter(inRange));
  return [
    ['Revenue', money(income), 'Wallet'],
    ['Expenses', money(cost), 'Receipt'],
    ['Net profit', money(income - cost), 'ChartSpline'],
  ];
};
function expenses() {
  const list = latest(db.expenses.filter(inRange).filter((x) => !filter || filter === x.category));
  return (
    header('Expenses', rangeControl() + primary('Add expense', 'expense')) +
    facts(totals()) +
    card(
      toolsRow(
        'Expense history',
        choices([...new Set(db.expenses.map((e) => e.category))], 'All categories'),
      ) +
        dataTable(['Expense', 'Category', 'Expense date', 'Frequency', 'Amount', ''], list, (x) => [
          esc(x.name),
          esc(x.category),
          displayDate(x.date),
          esc(x.recurring),
          money(x.amount),
          ib('Edit expense', 'Pencil', 'expense:' + x.id),
        ]),
    )
  );
}
function expense(id) {
  const x = get(db.expenses, id) || {};
  form(
    id ? 'Edit expense' : 'Add expense',
    [
      ['name', 'Expense', 'text', x.name, '', true],
      [
        'category',
        'Category',
        ['Rent', 'Payroll', 'Operations', 'Utilities', 'Equipment', 'Marketing', 'Other'],
        x.category,
      ],
      ['amount', 'Amount (' + currency() + ')', 'number', x.amount, 'min=".01" step=".01"'],
      ['date', 'Expense date', 'date', x.date || today, 'max="' + today + '"'],
      ['recurring', 'Frequency (label only)', ['One-time', 'Weekly', 'Monthly', 'Yearly'], x.recurring],
    ],
    'Save expense',
    (d) => {
      filter = '';
      if (!inRange(d)) reportRange = 'Last 12 months';
      return commit('expense', { ...d, id }, 'Expense saved');
    },
  );
}
function staff() {
  return (
    header('Staff', primary('Add staff', 'editStaff')) +
    teamStrip() +
    card(
      toolsRow('Team directory', choices(roles, 'All roles')) +
        table(
          ['Name', 'Role', 'Availability', 'Status', ''],
          db.staff
            .filter((x) => !filter || filter === x.role)
            .map((s) => [
              person(s, s.email),
              esc(s.role),
              esc(s.availability),
              pill(s.active ? 'Active' : 'Inactive'),
              group(
                accessButton(s, 'staff') +
                  link('Activity', 'staffLog:' + s.id) +
                  ib('Edit staff', 'Pencil', 'editStaff:' + s.id),
              ),
            ]),
        ),
    )
  );
}
function editStaff(id) {
  const s = get(db.staff, id) || { active: true, access: ['Attendance', 'Classes'] };
  form(
    id ? 'Edit staff account' : 'Add staff account',
    [
      ['name', 'Full name', 'text', s.name],
      ['email', 'Email address', 'email', s.email],
      ['phone', 'Phone number', 'tel', s.phone],
      ['role', 'Role', roles, s.role],
      ['availability', 'Availability', 'text', s.availability || 'Mon–Fri, 9 AM – 5 PM', '', true],
      ['photo', 'Profile photo', 'photo'],
      ['active', 'Active account', 'check', s.active],
      '<h3>Permissions</h3>',
      ...permissions.map((k) => ['perm' + k, k, 'check', s.access.includes(k)]),
      note(
        'Members includes plans, progress and renewal approvals. Payments includes expenses. Reports includes financial, attendance and rewards records. Rewards includes workout history.',
      ),
    ],
    'Save staff',
    (d) => {
      d.access = permissions.filter((k) => d['perm' + k]);
      permissions.forEach((k) => delete d['perm' + k]);
      filter = '';
      return commit('staff', { ...d, id }, 'Staff account saved');
    },
  );
}
function staffLog(id) {
  const s = get(db.staff, id);
  modal(
    'Staff activity',
    person(s, s.role) +
      details([
        ['Access', s.access.join(', ')],
        ['Availability', s.availability],
        ['Phone', s.phone],
        ['Email', s.email],
      ]) +
      table(
        ['Date', 'Activity'],
        latest([
          ...(s.events || [{ date: shift(-35), note: 'Account activated' }]),
          ...db.classes
            .filter((c) => c.trainer == id)
            .map((c) => ({ date: c.date, note: c.title + (c.cancelled ? ' · Cancelled' : ' · Scheduled') })),
        ]).map((e) => [displayDate(e.date), esc(e.note)]),
      ) +
      group(btn('Edit permissions', 'editStaff:' + id, 'UserCog')),
    true,
  );
}
function classes() {
  const mine = (c) => c.bookings.some((b) => b.member === SELF && b.status !== 'Cancelled');
  const dates = [...new Set(db.classes.map((c) => c.date))].sort();
  const list = db.classes
    .filter(
      (c) =>
        (!filter || filter === c.date) &&
        (tab === 'Cancelled' ? c.cancelled : !c.cancelled && (tab !== 'My bookings' || mine(c))),
    )
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  return (
    header(
      'Classes',
      owner()
        ? (isAdmin() ? btn('Add trainer', 'editStaff', 'UserPlus') : '') +
            primary('Schedule class', 'editClass', 'CalendarPlus')
        : '',
    ) +
    tabs(owner() ? ['Schedule', 'Trainers', 'Cancelled'] : ['Schedule', 'My bookings']) +
    (tab === 'Trainers'
      ? card(
          table(
            ['Trainer', 'Availability', 'Status', ''],
            db.staff
              .filter((x) => x.role === 'Trainer')
              .map((s) => [
                person(s, s.phone),
                esc(s.availability),
                pill(s.active ? 'Active' : 'Inactive'),
                isAdmin() ? link('Edit', 'editStaff:' + s.id) : '',
              ]),
          ),
        )
      : toolsRow(
          'Class schedule',
          select(
            'filter',
            [['', 'All dates'], ...dates.map((d) => [d, displayDate(d)])],
            filter,
            'Filter date',
          ),
        ) +
        (list.length
          ? dates
              .map((date) => {
                const dated = list.filter((c) => c.date === date);
                return dated.length
                  ? '<h3>' +
                      esc((date === today ? 'Today · ' : '') + displayDate(date)) +
                      '</h3><div class="grid cols3 schedule">' +
                      dated.map((c) => classTile(c, true)).join('') +
                      '</div>'
                  : '';
              })
              .join('')
          : empty('No classes here yet')))
  );
}
function editClass(id) {
  const c = get(db.classes, id) || {},
    trainers = db.staff.filter((s) => s.active && s.role === 'Trainer');
  if (!trainers.length) return toast('Add an active trainer first.');
  form(
    id ? 'Edit class' : 'Schedule class',
    [
      ['title', 'Class name', 'text', c.title, 'maxlength="48"'],
      ['picture', 'Class type', classPics.map((p, i) => [i, p]), c.picture],
      ['trainer', 'Trainer', trainers.map((t) => [t.id, t.name]), c.trainer],
      ['room', 'Location', 'text', c.room || 'Studio 1'],
      ['date', 'Class date', 'date', c.date || today, 'min="' + today + '"'],
      ['time', 'Start time', 'time', c.time || '09:00'],
      ['duration', 'Duration (minutes)', 'number', c.duration || 60, 'min="1"'],
      ['capacity', 'Capacity', 'number', c.capacity || 16, 'min="1"'],
    ],
    'Save class',
    (d) => {
      if ((c.bookings || []).filter((x) => x.status !== 'Cancelled').length > d.capacity)
        throw Error('Capacity cannot be lower than bookings.');
      d.trainer = +d.trainer;
      d.picture = +d.picture;
      filter = tab = '';
      return commit('class', { ...d, id }, 'Class scheduled');
    },
  );
}
function viewClass(id) {
  const c = get(db.classes, id),
    trainer = get(db.staff, c.trainer),
    booked = c.bookings.filter((b) => b.status !== 'Cancelled'),
    mine = related(booked, SELF)[0];
  let body =
    '<div class="schedule">' +
    classTile(c, true, false) +
    '</div>' +
    details([
      ['Date', displayDate(c.date)],
      ['Start', timeLabel(c.time) + ' · ' + c.duration + ' min'],
      ['Trainer', trainer?.name],
      ['Location', c.room],
    ]);
  if (c.cancelled) body += pill('Cancelled');
  else if (owner()) {
    body +=
      group(
        btn('Edit class', 'editClass:' + id, 'Pencil') +
          btn('Cancel class', 'cancelClass:' + id, 'X') +
          (booked.length < c.capacity ? primary('Add booking', 'newBooking:' + id) : ''),
      ) +
      '<h3>Bookings · ' +
      booked.length +
      ' / ' +
      c.capacity +
      '</h3>' +
      table(
        ['Member', 'Status', ''],
        c.bookings.map((b) => [
          person(member(b.member)),
          pill(b.status),
          group(
            (b.status === 'Pending' ? link('Approve', 'booking:' + id + ':' + b.member + ':Approved') : '') +
              (b.status !== 'Cancelled'
                ? link('Cancel', 'booking:' + id + ':' + b.member + ':Cancelled')
                : ''),
          ),
        ]),
      );
  } else
    body += mine
      ? group(pill(mine.status) + btn('Cancel booking', 'booking:' + id + ':' + SELF + ':Cancelled'))
      : c.date < today || (c.date === today && c.time < clock())
        ? pill('Started')
        : c.booked < c.capacity
          ? primary('Book class', 'booking:' + id + ':' + SELF + ':Pending', 'CalendarCheck')
          : pill('Class full');
  modal(c.title, body, owner());
}
function booking(id, mid, state) {
  if (state !== 'Cancelled' && !active(member(mid))) {
    closeModal();
    return toast('An active membership is required.');
  }
  return commit('booking', { id, member: +mid, status: state }, 'Booking ' + state.toLowerCase(), () =>
    viewClass(id),
  );
}
function equipment() {
  return (
    header('Equipment', primary('Add equipment', 'machine')) +
    facts([
      ['Total items', db.equipment.length, 'Dumbbell'],
      [
        'Needs service',
        db.equipment.filter((m) => ['Needs service', 'Out of order'].includes(m.condition)).length,
        'Wrench',
      ],
      ['Service due within 30 days', db.equipment.filter((m) => days(m.date) <= 30).length, 'CalendarDays'],
    ]) +
    card(
      table(
        ['Equipment', 'Condition', 'Last serviced', 'Next service', ''],
        db.equipment.map((m) => [
          esc(m.name),
          pill(m.condition),
          displayDate(m.history[0]?.date || ''),
          displayDate(m.date),
          group(link('Maintenance', 'service:' + m.id) + ib('Edit equipment', 'Pencil', 'machine:' + m.id)),
        ]),
      ),
    )
  );
}
const conditions = ['Excellent', 'Good', 'Needs service', 'Out of order'];
function machine(id) {
  const m = get(db.equipment, id) || {};
  form(
    id ? 'Edit equipment' : 'Add equipment',
    [
      ['name', 'Equipment name', 'text', m.name, '', true],
      ['condition', 'Condition', conditions, m.condition],
      ['date', 'Next service date', 'date', m.date || shift(90)],
    ],
    'Save equipment',
    (d) => {
      return commit('machine', { ...d, id }, 'Equipment saved');
    },
  );
}
function service(id) {
  const m = get(db.equipment, id);
  form(
    'Maintenance · ' + m.name,
    [
      ['completed', 'Service date', 'date', today, 'max="' + today + '"'],
      ['condition', 'Condition', conditions, m.condition],
      ['note', 'Work completed', 'textarea'],
      ['date', 'Next service date', 'date', shift(90), 'min="' + today + '"', true],
    ],
    'Record service',
    (d) => {
      return commit('service', { ...d, id }, 'Service recorded');
    },
    table(
      ['Service date', 'History'],
      m.history.map((h) => [displayDate(h.date), esc(h.note)]),
    ) + '<h3>Record maintenance</h3>',
  );
}
function reportData() {
  const members = db.members,
    tx = paid().filter(inRange),
    costs = db.expenses.filter(inRange),
    counts = {};
  for (const v of db.visits.filter(inRange)) counts[v.member] = (counts[v.member] || 0) + 1;
  const sorted = [...members].sort((a, b) => (counts[b.id] || 0) - (counts[a.id] || 0));
  const [from, end] = datesForReport(),
    prior = members.filter((m) => m.joined < from),
    retained = prior.filter((m) => (isMonthly(m) || m.expires >= end) && m.state === 'Active').length;
  const months = Array.from({ length: 12 }, (_, i) => month(-i)).filter((d) => d >= from && d <= end);
  if (tab === 'Attendance')
    return [
      ['Member', 'Visits', 'Last visit', 'Status'],
      sorted.map((m) => [
        m.name,
        counts[m.id] || 0,
        displayDate(db.visits.find((v) => v.member === m.id && v.date >= from && v.date <= end)?.date || ''),
        counts[m.id] ? 'Attended' : 'Inactive',
      ]),
    ];
  if (tab === 'Rewards')
    return [
      ['Reward program', 'Activity', 'Result'],
      [
        ['Referrals', 'Approved', db.referrals.filter((x) => inRange(x) && x.status === 'Approved').length],
        [
          'Loyalty',
          'Points earned',
          sum(
            db.points.filter((x) => inRange(x) && x.value > 0),
            (x) => x.value,
          ),
        ],
        [
          'Workout',
          'Attendance points',
          sum(
            db.points.filter((x) => inRange(x) && x.reason.startsWith('Workout')),
            (x) => x.value,
          ),
        ],
        [
          'Challenges',
          'Completions',
          sum(
            db.challenges,
            (c) =>
              c.participants.filter(
                (x) => x.status === 'Completed' && inRange({ date: x.completed || c.until }),
              ).length,
          ),
        ],
        ['Coupons', 'Redeemed', db.claims.filter(inRange).length],
      ],
    ];
  if (tab === 'Members')
    return [
      ['Measure', 'Result'],
      [
        ['New registrations', members.filter((m) => m.joined >= from && m.joined <= end).length],
        ['Members at start', prior.length],
        ['Memberships still valid at end', retained],
        ['Estimated retention', prior.length ? ((100 * retained) / prior.length).toFixed(1) + '%' : '—'],
        [
          'Most active',
          sorted.length ? sorted[0].name + ' · ' + (counts[sorted[0].id] || 0) + ' visits' : '—',
        ],
        [
          'Least active',
          sorted.length ? sorted.at(-1).name + ' · ' + (counts[sorted.at(-1).id] || 0) + ' visits' : '—',
        ],
        ['No visits', sorted.filter((m) => !counts[m.id]).length],
      ],
    ];
  if (tab === 'Expenses')
    return [
      ['Category', 'Entries', 'Total costs'],
      [...new Set(costs.map((x) => x.category))].map((c) => {
        const xs = costs.filter((x) => c === x.category);
        return [c, xs.length, money(sum(xs))];
      }),
    ];
  return [
    ['Month', 'Plan sales', 'Monthly fees paid', 'Revenue', 'Expenses', 'Net profit'],
    months.map((date) => {
      const match = (x) => x.date.startsWith(date.slice(0, 7)),
        a = tx.filter(match),
        b = costs.filter(match);
      return [
        displayDate(date, 'month') + ' ' + date.slice(0, 4),
        a.filter((x) => !x.monthly_due && /membership|renewal/i.test(x.label)).length,
        money(sum(a.filter((x) => x.monthly_due))),
        money(sum(a)),
        money(sum(b)),
        money(sum(a) - sum(b)),
      ];
    }),
  ];
}
function reports() {
  const [head, rows] = reportData();
  return (
    header('Reports', rangeControl() + primary('Export report', 'exportReport', 'Download')) +
    facts(totals()) +
    tabs(['Financials', 'Members', 'Expenses', 'Attendance', 'Rewards']) +
    card(dataTable(head, rows, (r) => r.map(esc))) +
    (tab === 'Attendance' ? note('Members are sorted by number of visits.') : '') +
    (tab === 'Members'
      ? note(
          'Estimated retention uses current account status for monthly billing and expiry dates for plans.',
        )
      : '') +
    (!tab || tab === 'Financials' ? finance() : '')
  );
}
const managementPages = {
  Members: members,
  Memberships: memberships,
  'My membership': memberships,
  'My profile': myProfile,
  'My progress': progressPage,
  Attendance: attendance,
  Payments: payments,
  Expenses: expenses,
  Staff: staff,
  Equipment: equipment,
  Classes: classes,
  Reports: reports,
};
const managementActions = {
  review,
  editMember,
  profile,
  logProgress,
  managePlan,
  assign: (id) => managePlan(0, id),
  plan: editPlan,
  requestPlan,
  qr,
  scan,
  checkin,
  checkout,
  visit: (id) => {
    const msg = startVisit(id);
    if (msg) {
      closeModal();
      toast(msg);
    }
  },
  deleteMember(id) {
    const m = member(id);
    confirmBox(
      'Archive member',
      'Remove ' + m.name + ' from the directory and disconnect their login? History is retained.',
      'Archive',
      () => commit('archive', { member: +id }, 'Member archived'),
      true,
    );
  },
  payment,
  expense,
  pay,
  receipt,
  downloadReceipt: (id) => receipt(id, true),
  refund,
  editStaff,
  staffLog,
  machine,
  service,
  class: viewClass,
  editClass,
  booking,
  cancelClass(id) {
    const c = get(db.classes, id);
    confirmBox(
      'Cancel class',
      'Cancel ' + c.title + ' and all bookings on ' + displayDate(c.date) + '?',
      'Cancel class',
      () => commit('cancelClass', { id }, 'Class cancelled'),
      true,
    );
  },
  newBooking(id) {
    form('Add booking', [memberField()], 'Confirm booking', (d) => {
      if (!active(member(d.member))) throw Error('An active membership is required.');
      booking(id, d.member, 'Approved');
    });
  },
  exportVisits: () =>
    csv('Attendance', [
      ['Record number', 'Name', 'Date', 'Check-in', 'Check-out'],
      ...getAttendance().map((x) => [x.member, member(x.member)?.name, x.date, x.start, x.end]),
    ]),
  exportPayments: () =>
    csv('Transactions', [
      [
        'Member',
        'Receipt',
        'Description',
        'Amount (' + currency() + ')',
        'Status',
        'Method',
        'Date',
        'Monthly due date',
      ],
      ...payList().map((x) => [
        member(x.member)?.name,
        x.id,
        x.label,
        x.amount,
        x.status,
        x.method,
        x.date,
        x.monthly_due || '',
      ]),
    ]),
  exportReport() {
    const [h, rows] = reportData();
    csv(tab || 'Financials', [h, ...rows]);
  },
};

function teamStrip() {
  const coaches = db.staff.filter((s) => s.role === 'Trainer' && (!filter || filter === s.role));
  if (!coaches.length) return '';
  return (
    '<div class="coaches">' +
    coaches
      .map(
        (s, i) =>
          `<button class="coach" data-do="staffLog:${s.id}">${avatar(s, 42)}<span>${esc(s.name)}<small>Trainer</small></span></button>`,
      )
      .join('') +
    '</div>'
  );
}
