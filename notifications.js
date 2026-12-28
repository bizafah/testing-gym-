'use strict';
function announcements() {
  const msgs = owner() ? db.messages : myMessages();
  return (
    header(
      owner() ? 'Announcements' : 'Notifications',
      owner() ? primary('New message', 'compose', 'Send') : btn('Mark all as read', 'readAll', 'CheckCheck'),
    ) +
    card(
      toolsRow(owner() ? 'Messages and current reminders' : 'Inbox', choices(topics, 'All types')) +
        '<div class="timeline">' +
        (msgs
          .filter((m) => !filter || m.type === filter)
          .map((m) =>
            row(
              pair(m.title, m.body),
              '<div class="pair">' +
                pill(m.type) +
                '<small>' +
                displayDate(m.date) +
                (owner()
                  ? ' · ' + esc(m.member ? member(m.member)?.name || 'Former member' : 'All members')
                  : '') +
                '</small></div>',
            ),
          )
          .join('') || empty('No messages here')) +
        '</div>',
    )
  );
}
function compose(id, n = 0) {
  const templates = [
    '',
    'Your membership is expiring soon. Review available plans in My membership.',
    'Please review your outstanding balance in Payments.',
    'Your membership renewal is ready to review.',
    'A new challenge is available in My rewards.',
  ];
  form(
    'New message',
    [
      ['type', 'Notification type', topics, topics[n]],
      ['target', 'Audience', ['All members', 'Individual member'], id ? 'Individual member' : 'All members'],
      memberField(id),
      ['title', 'Subject', 'text', n ? topics[n] : '', 'maxlength="90"', true],
      ['body', 'Message', 'textarea', templates[n]],
      note('Messages appear in the member inbox inside Repflow.'),
    ],
    'Send notification',
    (d) => {
      filter = '';
      return commit(
        'message',
        { ...d, member: d.target === 'All members' ? null : d.member },
        'Notification sent to the member inbox',
      );
    },
  );
  const f = $('#editor'),
    toggle = () => {
      const input = f.elements.member;
      input.disabled = f.elements.target.value === 'All members';
      input.closest('label').style.display = input.disabled ? 'none' : '';
    };
  toggle();
  f.elements.target.onchange = toggle;
  f.elements.type.onchange = () => {
    const ix = topics.indexOf(f.elements.type.value);
    if (!f.elements.body.value || templates.includes(f.elements.body.value))
      f.elements.body.value = templates[ix];
    if (!f.elements.title.value || topics.includes(f.elements.title.value))
      f.elements.title.value = topics[ix];
  };
}
const ruleNames = {
  referral: 'Points per referral',
  refDiscount: 'Referral discount (%)',
  renewal: 'Renewal points',
  bonus: 'Annual loyalty bonus',
  redemption: 'Minimum redemption points',
  weekly: 'Weekly visit target',
  monthly: 'Monthly visit target',
  workout: 'Points per workout',
  streak: 'Streak target (days)',
  streakBonus: 'Streak bonus points',
  attendanceDiscount: 'Monthly target discount (%)',
};
function rules() {
  form(
    'Reward rules',
    Object.entries(ruleNames).map(([key, label]) => [
      key,
      label,
      'number',
      db.rules[key],
      ['weekly', 'monthly', 'streak'].includes(key)
        ? 'min="1" max="' + (key === 'weekly' ? 7 : 31) + '"'
        : 'min="0"' + (label.includes('%') ? ' max="100"' : ''),
    ]),
    'Save rules',
    (d) => {
      return commit('rules', d, 'Reward rules saved');
    },
    '',
    true,
  );
}
function pointHistory(id) {
  return table(
    ['Date', 'Activity', 'Points'],
    related(db.points, id).map((x) => [
      displayDate(x.date),
      esc(x.reason),
      '<span class="' +
        (x.value >= 0 ? 'green' : 'red') +
        '">' +
        (x.value >= 0 ? '+' : '') +
        count(x.value) +
        '</span>',
    ]),
    'No points activity yet',
  );
}
function givePoints(id) {
  form(
    'Award points',
    [
      memberField(id),
      ['value', 'Points', 'number', 50, 'min="1"'],
      [
        'reason',
        'Reason',
        [
          'Loyalty bonus',
          'Workout attendance',
          'Workout streak',
          'Referral bonus',
          'Challenge completed',
          'Membership renewal',
        ],
      ],
    ],
    'Award points',
    (d) => {
      return commit('award', d, 'Points awarded');
    },
  );
}
function rewards() {
  const titles = ['Referrals', 'Loyalty', 'Workouts', 'Challenges'];
  const self = selfMember(),
    ref = owner() ? db.referrals : related(db.referrals, SELF),
    approved = ref.filter((r) => r.status === 'Approved'),
    w = workout(SELF);
  let body = '';
  if (tab === 'Loyalty') {
    body = owner()
      ? card(
          toolsRow('Point balances', primary('Award points', 'givePoints'), 'Search members') +
            dataTable(
              ['Member', 'Plan', 'Points balance', ''],
              db.members.filter((m) => matchMember(m.id)),
              (m) => [
                personLink(m.id),
                esc(billingLabel(m)),
                count(balance(m.id)),
                can('Members') ? link('History', 'profile:' + m.id + ':Rewards') : '',
              ],
            ),
        ) +
        section(
          'Recent points activity',
          table(
            ['Member', 'Source', 'Date', 'Points'],
            db.points
              .slice(0, 12)
              .map((x) => [personLink(x.member), esc(x.reason), displayDate(x.date), count(x.value)]),
          ),
        )
      : section('Points history', pointHistory(SELF), link('Redeem points', 'go:Discounts')) +
        note(
          'Earn ' +
            db.rules.renewal +
            ' points on renewal and ' +
            db.rules.bonus +
            ' bonus points on a yearly plan or after one year of membership.',
        );
  } else if (tab === 'Workouts') {
    if (owner()) {
      const totals = new Map();
      for (const v of db.visits) {
        if (!totals.has(v.member)) totals.set(v.member, new Set());
        totals.get(v.member).add(v.date);
      }
      const list = db.members
        .filter((m) => matchMember(m.id))
        .map((m) => ({ m, n: [...(totals.get(m.id) || [])].filter((d) => d >= month(0)).length }))
        .sort((a, b) => b.n - a.n);
      body = card(
        toolsRow('Workout achievements', btn('Award points', 'givePoints', 'Award'), 'Search members') +
          dataTable(['Member', 'Last 7 days', 'This month', 'Streak', 'Milestone'], list, ({ m, n }) => {
            const w = workout(m.id);
            return [
              personLink(m.id),
              w.week + ' / ' + db.rules.weekly,
              n + ' / ' + db.rules.monthly,
              w.streak + ' days',
              n >= db.rules.monthly
                ? pill('Monthly target', 'green')
                : w.week >= db.rules.weekly
                  ? pill('Weekly target', 'green')
                  : pill('In progress'),
            ];
          }),
      );
    } else {
      const programs = [
        [
          'Weekly attendance',
          w.week,
          db.rules.weekly,
          'Earn ' + db.rules.workout + ' points per workout day.',
        ],
        [
          'Monthly attendance',
          w.month,
          db.rules.monthly,
          'Unlock a ' + db.rules.attendanceDiscount + '% renewal discount.',
        ],
        [
          'Workout streak',
          w.streak,
          db.rules.streak,
          'Earn ' + db.rules.streakBonus + ' extra points for each streak.',
        ],
      ];
      body =
        grid(
          programs
            .map(([name, n, target, reason]) =>
              section(
                name,
                '<h3>' +
                  n +
                  ' / ' +
                  target +
                  ' days</h3>' +
                  progress(n, target) +
                  note(reason) +
                  (n >= target ? pill('Target reached', 'green') : ''),
              ),
            )
            .join(''),
        ) + section('Workout achievements', pointHistoryFiltered(), link('View discounts', 'go:Discounts'));
    }
  } else if (tab === 'Challenges') {
    body =
      toolsRow(
        'Fitness challenges',
        choices(['Active', 'Upcoming', 'Completed'], 'All challenges') +
          (owner() ? primary('Create challenge', 'newChallenge') : ''),
      ) +
      '<div class="grid cols2">' +
      (db.challenges
        .filter((c) => !filter || filter === challengeState(c))
        .map((c) => card(challengeRow(c)))
        .join('') || empty('No matching challenges')) +
      '</div>';
  } else {
    const toolbar = owner()
      ? btn('Referral codes', 'codes', 'QrCode') + primary('Add referral', 'addReferral')
      : '';
    body =
      (owner()
        ? ''
        : section(
            'My referral code',
            '<div class="coupon">' +
              esc(self.code) +
              '</div>' +
              note(
                'Share your code with a friend. Earn ' +
                  db.rules.referral +
                  ' points when their referral is approved.',
              ),
            btn('Copy code', 'share', 'Copy'),
          )) +
      card(
        toolsRow('Referral history', toolbar) +
          dataTable(
            [...(owner() ? ['Referrer'] : []), 'Referred member', 'Date', 'Points', 'Status', ''],
            ref,
            (r) => [
              ...(owner() ? [personLink(r.member)] : []),
              esc(r.friend),
              displayDate(r.date),
              count(r.points),
              pill(r.status),
              owner() && r.status === 'Pending'
                ? group(link('Approve', 'approveRef:' + r.id) + link('Reject', 'rejectRef:' + r.id))
                : '',
            ],
          ),
      );
  }
  const stats = owner()
    ? [
        ['Approved referrals', approved.length, 'Users'],
        ['Points in circulation', count(sum(db.points, (p) => p.value)), 'Coins'],
        [
          'Active challenges',
          db.challenges.filter((c) => challengeState(c) === 'Active').length,
          'Trophy',
          'rewardChallenges',
        ],
      ]
    : [
        ['Available points', count(balance(SELF)), 'Coins', 'go:Discounts'],
        ['Approved referrals', approved.length, 'Users'],
        ['Workout streak', w.streak + ' days', 'Flame'],
      ];
  return (
    header(
      owner() ? 'Rewards' : 'My rewards',
      owner()
        ? isAdmin()
          ? btn('Reward rules', 'rules', 'Settings2')
          : ''
        : primary('Redeem points', 'go:Discounts', 'Gift'),
    ) +
    facts(stats) +
    tabs(titles) +
    body
  );
}
function pointHistoryFiltered() {
  const xs = related(db.points, SELF).filter((x) => x.reason.startsWith('Workout'));
  return table(
    ['Date', 'Achievement', 'Points'],
    xs.map((x) => [displayDate(x.date), esc(x.reason), '+' + count(x.value)]),
  );
}
function approveRef(id) {
  const r = get(db.referrals, id);
  form(
    'Approve referral',
    [
      ['points', 'Points to award', 'number', db.rules.referral],
      ['discount', 'Discount (%)', 'number', db.rules.refDiscount, 'min="0" max="100"'],
    ],
    'Approve referral',
    (d) => {
      return commit(
        'reviewReferral',
        { id, value: d.points, discount: d.discount, status: 'Approved' },
        'Referral approved',
      );
    },
    note(
      'Reward ' +
        member(r.member)?.name +
        ' for referring ' +
        r.friend +
        '. Set either value to zero to skip it.',
    ),
  );
}
const challengeState = (c) => (c.from > today ? 'Upcoming' : c.until < today ? 'Completed' : 'Active');
function challengeRow(c) {
  const state = challengeState(c),
    p = related(c.participants, SELF)[0];
  return (
    '<div class="reward"><div class="profileTop"><h3>' +
    esc(c.name) +
    '</h3>' +
    pill(!owner() && p?.status === 'Completed' ? 'Completed' : state) +
    '</div>' +
    note(displayDate(c.from, 'short') + ' – ' + displayDate(c.until) + ' · ' + c.target + ' workouts') +
    '<div class="metric-label">' +
    icon('Trophy') +
    count(c.reward) +
    ' points' +
    (c.discount ? ' + ' + c.discount + '% off' : '') +
    '</div>' +
    (owner()
      ? note(c.participants.length + ' participants')
      : p
        ? '<div>' +
          note(p.progress + ' / ' + c.target + ' workouts') +
          progress(p.progress, c.target) +
          '</div>'
        : note(c.criteria)) +
    group(
      btn('Leaderboard', 'challenge:' + c.id, 'ChartColumn') +
        (owner()
          ? ib('Edit challenge', 'Pencil', 'newChallenge:' + c.id)
          : !p && state === 'Active'
            ? primary('Join', 'join:' + c.id)
            : ''),
    ) +
    '</div>'
  );
}
function newChallenge(id) {
  const c = get(db.challenges, id) || {};
  form(
    id ? 'Edit challenge' : 'Create challenge',
    [
      ['name', 'Challenge name', 'text', c.name, '', true],
      ['from', 'Start date', 'date', c.from || today],
      ['until', 'End date', 'date', c.until || shift(30)],
      ['target', 'Workout days required', 'number', c.target || 15, 'min="1"'],
      ['reward', 'Points', 'number', c.reward ?? 250],
      ['discount', 'Discount (%)', 'number', c.discount ?? 5, 'min="0" max="100"'],
      ['criteria', 'Eligibility', ['All active members', ...db.plans.map((x) => x.name)], c.criteria],
      ['announce', 'Announce to all members', 'check', !id],
    ],
    'Save challenge',
    (d) => {
      if (days(d.until, d.from) + 1 < d.target)
        throw Error('Choose a date range long enough for the workout target.');
      filter = '';
      return commit('challenge', { ...d, id }, 'Challenge saved');
    },
  );
}
function challenge(id) {
  const c = get(db.challenges, id);
  const list = [...c.participants].sort((a, b) => b.progress - a.progress);
  modal(
    c.name,
    note(c.criteria + ' · ' + c.target + ' workout days by ' + displayDate(c.until)) +
      details([
        ['Points', count(c.reward)],
        ['Renewal discount', c.discount + '%'],
      ]) +
      table(
        ['Rank', 'Participant', 'Workouts', 'Completion'],
        list.map((x, i) => {
          const m = member(x.member),
            ready = x.progress >= c.target;
          const participant = owner() ? person(m) : x.member === SELF ? 'You' : 'Participant ' + (i + 1);
          return [
            i + 1,
            participant,
            x.progress + ' / ' + c.target,
            x.status === 'Completed'
              ? pill('Completed')
              : ready && owner()
                ? link('Approve', 'complete:' + c.id + ':' + x.member)
                : ready
                  ? pill('Pending')
                  : pill('In progress'),
          ];
        }),
        'No participants yet',
      ) +
      (!owner() && !related(list, SELF).length && challengeState(c) === 'Active'
        ? primary('Join challenge', 'join:' + id)
        : ''),
    true,
  );
}
function join(id) {
  const c = get(db.challenges, id),
    m = selfMember();
  if (!active(m) || (c.criteria !== 'All active members' && c.criteria !== plan(m.plan)?.name)) {
    closeModal();
    return toast('This challenge requires ' + c.criteria.toLowerCase() + '.');
  }
  return commit('join', { id }, 'Challenge joined', () => challenge(id));
}
function complete(id, mid) {
  return commit('complete', { id, member: +mid }, 'Completion approved', () => challenge(id));
}
const discountLabel = (c) => (c.kind === 'Fixed' ? money(c.value) : c.value + '%') + ' off';
const claimed = (c) => db.claims.filter((x) => x.coupon == c.id);
const costFor = (c) => (c.cost ? Math.max(c.cost, db.rules.redemption) : 0);
function eligible(c) {
  const m = selfMember();
  if (c.expires < today) return 'Expired';
  if (claimed(c).some((x) => x.member === SELF)) return 'Redeemed';
  if (c.claimed >= c.limit) return 'Limit reached';
  if (
    c.eligibility !== 'All members' &&
    (!active(m) || (c.eligibility !== 'Active members' && c.eligibility !== plan(m.plan)?.name))
  )
    return 'Not eligible';
  if (balance(SELF) < costFor(c)) return 'Need ' + (costFor(c) - balance(SELF)) + ' more points';
  return 'Available';
}
function discounts() {
  const list = owner() ? db.claims : related(db.claims, SELF);
  const title =
    header(
      'Discounts',
      owner() ? primary('Create coupon', 'coupon') : pill(count(balance(SELF)) + ' points'),
    ) + tabs(owner() ? ['Coupons', 'Redemptions', 'Usage report'] : ['Available', 'My coupons', 'Used']);
  if (tab === 'Usage report')
    return (
      title +
      card(
        table(
          ['Code', 'Redemptions', 'Used', 'Points redeemed', 'Limit'],
          db.coupons.map((c) => [
            esc(c.code),
            claimed(c).length,
            claimed(c).filter((x) => x.used).length,
            count(sum(claimed(c), (x) => x.cost)),
            c.limit,
          ]),
        ),
      )
    );
  if (['Redemptions', 'My coupons', 'Used'].includes(tab))
    return (
      title +
      card(
        dataTable(
          [...(owner() ? ['Member'] : []), 'Code', 'Value', 'Redeemed', 'Expires', 'Status', ''],
          list.filter((x) => owner() || !!x.used === (tab === 'Used')),
          (x) => [
            ...(owner() ? [personLink(x.member)] : []),
            esc(x.code),
            discountLabel(x),
            displayDate(x.date),
            displayDate(x.expires),
            pill(x.used ? 'Used' : x.expires < today ? 'Expired' : 'Available'),
            !x.used && x.expires >= today
              ? owner()
                ? link('Mark used', 'useCoupon:' + x.id)
                : isMonthly(selfMember())
                  ? muted('Show at desk')
                  : link('Apply at renewal', 'applyCoupon:' + x.id)
              : '',
          ],
          'No coupons in this section',
        ),
      )
    );
  return (
    title +
    grid(
      db.coupons
        .map((c) => {
          const state = owner() ? '' : eligible(c);
          return (
            '<div class="panel reward"><div class="profileTop"><span class="coupon">' +
            esc(c.code) +
            '</span>' +
            icon('TicketPercent', 23) +
            '</div><h2>' +
            discountLabel(c) +
            '</h2>' +
            note(c.eligibility + ' · ' + count(costFor(c)) + ' points') +
            '<small>Expires ' +
            displayDate(c.expires) +
            '</small>' +
            group(
              owner()
                ? btn('Edit coupon', 'coupon:' + c.id, 'Pencil') +
                    muted(claimed(c).length + ' / ' + c.limit + ' claimed')
                : state === 'Available'
                  ? primary('Redeem', 'redeem:' + c.id, 'Gift')
                  : pill(state),
            ) +
            '</div>'
          );
        })
        .join(''),
    )
  );
}
function coupon(id) {
  const c = get(db.coupons, id) || {};
  form(
    id ? 'Edit coupon' : 'Create coupon',
    [
      ['code', 'Coupon code', 'text', c.code, 'maxlength="24"'],
      ['kind', 'Discount type', ['Percentage', 'Fixed'], c.kind],
      ['value', 'Discount amount', 'number', c.value, 'min="0.01" step=".01"'],
      ['expires', 'Expiry date', 'date', c.expires || shift(30)],
      ['cost', 'Required points', 'number', c.cost ?? 200],
      ['limit', 'Redemption limit', 'number', c.limit || 20, 'min="1"'],
      [
        'eligibility',
        'Eligibility',
        ['All members', 'Active members', ...db.plans.map((p) => p.name)],
        c.eligibility,
        '',
        true,
      ],
    ],
    'Save coupon',
    (d) => {
      d.code = d.code.toUpperCase();
      if (d.kind === 'Percentage' && d.value > 100) throw Error('Choose a percentage up to 100.');
      if (db.coupons.some((x) => x.id != id && x.code === d.code))
        throw Error('That code is already in use.');
      tab = '';
      return commit('coupon', { ...d, id }, 'Coupon saved');
    },
  );
}
function redeem(id) {
  const c = get(db.coupons, id),
    cost = costFor(c);
  if (eligible(c) !== 'Available') return;
  confirmBox(
    'Redeem ' + c.code,
    'Use ' + count(cost) + ' points for ' + discountLabel(c) + ' your next membership?',
    'Redeem',
    () => {
      tab = 'My coupons';
      return commit('redeem', { id }, 'Coupon ready for your next renewal');
    },
  );
}
function settings() {
  const g = db.gym;
  const entries = [
    ['Gym information', g.name + ' · ' + g.address, 'Building2', 'settingsForm:gym'],
    [
      'Membership settings',
      'Flag memberships expiring in the next ' + g.days + ' days',
      'IdCard',
      'settingsForm:membership',
    ],
    ['Attendance settings', 'QR access and membership grace period', 'ScanLine', 'settingsForm:attendance'],
    ['Reward rules', 'Referral, loyalty and workout settings', 'Gift', 'rules'],
    ['Notifications', 'Manage reminder and announcement preferences', 'Bell', 'settingsForm:notifications'],
    ['Staff permissions', 'Configure access by staff account', 'ShieldCheck', 'go:Staff'],
    ['Account details', g.owner + ' · ' + g.email, 'User', 'settingsForm:account'],
    ['Password', 'Change your sign-in password', 'LockKeyhole', 'password'],
  ];
  return (
    header('Settings') +
    card(
      entries
        .map(([name, sub, i, a]) => row(icon(i, 20) + pair(name, sub), icon('ChevronRight'), a))
        .join(''),
    ) +
    note(
      'Gym time zone · ' +
        g.timezone +
        ' · Billing currency · ' +
        currency() +
        ' · Account details are public gym contact details. Your sign-in email stays unchanged.',
    )
  );
}
function settingsForm(type) {
  const g = db.gym;
  const configs = {
    gym: [
      'Gym information',
      [
        ['name', 'Gym name', 'text', g.name, 'readonly'],
        ['phone', 'Phone', 'tel', g.phone],
        ['address', 'Address', 'text', g.address, '', true],
        ['logo', 'Gym logo', 'photo'],
      ],
    ],
    account: [
      'Account details',
      [
        ['owner', 'Full name', 'text', g.owner],
        ['email', 'Gym contact email', 'email', g.email],
        ['photo', 'Profile photo', 'photo'],
      ],
    ],
    membership: [
      'Membership settings',
      [
        ['days', 'Expiry reminder window (days)', 'number', g.days, 'min="1" max="365"', true],
        note('Change plan prices, durations and renewal discounts in Memberships.'),
      ],
    ],
    attendance: [
      'Attendance settings',
      [
        ['grace', 'Grace period after expiry (days)', 'number', g.grace, 'min="0" max="90"', true],
        ['allowQR', 'Allow QR check-in', 'check', g.allowQR],
      ],
    ],
    notifications: [
      'Notifications',
      [
        ['notifyExpiry', 'Expiry reminders', 'check', g.notifyExpiry],
        ['notifyPay', 'Payment reminders', 'check', g.notifyPay],
        ['notifyRenew', 'Renewal notifications', 'check', g.notifyRenew],
        ['notifyChallenge', 'Challenge announcements', 'check', g.notifyChallenge],
      ],
    ],
  };
  const [title, list] = configs[type];
  form(title, list, 'Save changes', (d) => {
    return commit('settings', { ...d, section: type }, 'Settings saved');
  });
}
const engagementPages = {
  Announcements: announcements,
  Notifications: announcements,
  Rewards: rewards,
  'My rewards': rewards,
  Discounts: discounts,
  Settings: settings,
};
const engagementActions = {
  rules,
  givePoints,
  approveRef,
  newChallenge,
  challenge,
  join,
  complete,
  coupon,
  redeem,
  compose,
  settingsForm,
  password,
  readAll() {
    return commit(
      'read',
      {
        items: myMessages()
          .slice(0, 5000)
          .map((m) => 'member' + m.id),
      },
      'Notifications marked as read',
    );
  },
  rewardChallenges() {
    tab = 'Challenges';
    filter = '';
    renderPage();
  },
  addReferral() {
    form(
      'Add referral',
      [memberField(), ['friend', 'Referred member name', 'text', '', '', true]],
      'Add referral',
      (d) => commit('referral', d, 'Referral recorded'),
      note('Select the member who shared their code.'),
    );
  },
  rejectRef(id) {
    confirmBox(
      'Reject referral',
      'Reject this referral without awarding points?',
      'Reject',
      () => commit('reviewReferral', { id, status: 'Rejected' }, 'Referral rejected'),
      true,
    );
  },
  codes() {
    form('Referral codes', [memberField()], 'View referral code', (d) =>
      modal('Referral code', pair(member(d.member).name, member(d.member).code)),
    );
  },
  newCode(id) {
    return commit('newCode', { member: +id }, 'Code generated', () => profile(id, 'Rewards'));
  },
  async share() {
    try {
      await navigator.clipboard.writeText(selfMember().code);
      toast('Referral code copied');
    } catch {
      modal('Copy referral code', '<input readonly value="' + esc(selfMember().code) + '">');
      dialog.querySelector('input').select();
    }
  },
  useCoupon(id) {
    confirmBox('Mark as used', 'This coupon will no longer be available for renewal.', 'Mark used', () =>
      commit('useCoupon', { id }, 'Coupon marked used'),
    );
  },
  applyCoupon(id) {
    requestPlan(selfMember().plan);
    const f = $('#editor');
    if (f?.elements.voucher) {
      f.elements.voucher.value = id;
      f.elements.voucher.onchange();
    }
  },
};
