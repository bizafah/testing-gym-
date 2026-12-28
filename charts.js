'use strict';
const colors = ['#FF7138', '#119F92', '#397BDE', '#F5A623'];
function curve(points, s = 0.15) {
  return points.reduce((d, [x, y], i) => {
    if (!i) return 'M' + x + ' ' + y;
    const [u, v] = points[i - 1],
      [a, b] = points[i - 2] || points[0],
      [c, e] = points[i + 1] || points[i];
    return (
      d +
      ' C' +
      (u + s * (x - a)) +
      ' ' +
      (v + s * (y - b)) +
      ' ' +
      (x - s * (c - u)) +
      ' ' +
      (y - s * (e - v)) +
      ' ' +
      x +
      ' ' +
      y
    );
  }, '');
}
function metric(label, value, trend, i, ic, action, vs = 'vs last month') {
  return (
    '<button type="button" class="panel metric"' +
    act(action) +
    '><div class="metric-label"><span class="kicon" style="--tone:' +
    colors[i] +
    '">' +
    icon(ic, 18) +
    '</span>' +
    esc(label) +
    '</div><div class="bigval">' +
    esc(value) +
    '</div><div class="delta">' +
    (trend === null
      ? esc(i === 1 ? vs : 'No comparison yet')
      : '<b class="' +
        (trend < 0 ? 'loss' : '') +
        '">' +
        icon(trend < 0 ? 'ArrowDownRight' : 'ArrowUpRight', 15) +
        Math.abs(trend) +
        '%</b> ' +
        esc(vs)) +
    '</div>' +
    '</button>'
  );
}
function series() {
  const num =
    period === 'Last 6 months' ? 6 : period === 'Last 30 days' ? 30 : period === 'Last 7 days' ? 7 : 12;
  const daily = num === 7 || num === 30;
  const dates = Array.from({ length: num }, (_, i) => (daily ? shift(1 - num + i) : month(1 - num + i)));
  return dates.map((d) => {
    const match = (x) => (daily ? x.date === d : x.date.slice(0, 7) === d.slice(0, 7));
    return {
      label: displayDate(d, daily ? 'short' : 'month'),
      date: d,
      rev: sum(paid().filter(match)),
      exp: sum(db.expenses.filter(match)),
    };
  });
}
function finance() {
  const data = series(),
    top = Math.max(1000, ...data.flatMap((d) => [d.rev, d.exp]));
  const step = top >= 25000 ? 10000 : top >= 10000 ? 5000 : top >= 5000 ? 2000 : 500;
  const max = Math.ceil((top * 1.06) / step) * step;
  const ticks = max % 6000 === 0 ? 6 : 5;
  const positions = data.map((d, i) => (i / (data.length - 1)) * 100);
  const plot = (key) =>
    curve(
      data.map((d, i) => [positions[i] * 8, 228 - (d[key] / max) * 228]),
      0.155,
    );
  const rev = plot('rev'),
    exp = plot('exp');
  const paths =
    '<svg class="plot" viewBox="0 0 800 228" preserveAspectRatio="none"><defs><linearGradient id="revFill" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#FF7138" stop-opacity=".36"/><stop offset=".98" stop-color="#FF7138" stop-opacity=".015"/></linearGradient></defs><path fill="url(#revFill)" d="' +
    rev +
    ' V228 H0 Z"/><path d="' +
    exp +
    '" fill="none" stroke="var(--chart)" stroke-dasharray="5 6" stroke-width="2" stroke-linecap="round" vector-effect="non-scaling-stroke"/><path fill="none" stroke="#FF7138" stroke-width="3.1" stroke-linecap="round" d="' +
    rev +
    '" vector-effect="non-scaling-stroke"/></svg>';
  const grids = Array.from({ length: ticks + 1 }, (_, i) => {
    const value = (max * (ticks - i)) / ticks;
    return (
      '<div class="gridline" style="top:' +
      (i * 100) / ticks +
      '%"><span>' +
      (value >= 1000 ? money(value / 1000) + 'k' : money(value)) +
      '</span></div>'
    );
  }).join('');
  const labels = data
    .map(
      ({ label }, i) =>
        '<span class="xlabel ' +
        (i % 2 ? 'odd' : '') +
        '" style="left:' +
        positions[i] +
        '%">' +
        esc(label) +
        '</span>',
    )
    .filter((_, i) => data.length !== 30 || i % 5 === 0 || i === 29)
    .join('');
  const tooltip = data
    .map(
      (d, i) =>
        '<div class="hoverpoint" tabindex="0" aria-label="' +
        esc(d.label + ' revenue ' + money(d.rev) + ', expenses ' + money(d.exp)) +
        '" style="left:' +
        positions[i] +
        '%;width:' +
        100 / (data.length - 1) +
        '%;--y:' +
        (1 - d.rev / max) * 100 +
        '%"><div class="marker"></div><div class="tooltip ' +
        (positions[i] > 63 ? 'tipLeft' : positions[i] < 37 ? 'tipRight' : '') +
        '"><strong>' +
        esc(d.label) +
        '</strong><span>Revenue <b>' +
        money(d.rev) +
        '</b></span><span>Expenses <b>' +
        money(d.exp) +
        '</b></span></div></div>',
    )
    .join('');
  return section(
    'Revenue overview',
    '<div class="legend"><span><i></i>Revenue</span><span><i></i>Expenses</span></div><div class="chart">' +
      grids +
      paths +
      labels +
      tooltip +
      '</div>',
    select(
      'period',
      ['Last 12 months', 'Last 6 months', 'Last 30 days', 'Last 7 days'],
      period,
      'Revenue period',
      'compact',
    ),
    'finance',
  );
}
function classTile(c, detail = false, interactive = true) {
  const trainer = get(db.staff, c.trainer),
    n = c.booked;
  return (
    '<' +
    (interactive ? 'button' : 'div') +
    ' class="classTile photo' +
    c.picture +
    '"' +
    (interactive ? act('class:' + c.id) : '') +
    '><img src="' +
    photos['class' + c.picture] +
    '" alt=""><span class="classInfo"><strong>' +
    esc(c.title) +
    '</strong><span class="classMeta">' +
    icon('Clock3', 14) +
    timeLabel(c.time) +
    '<i></i>' +
    icon('Users', 15) +
    n +
    '/' +
    c.capacity +
    '</span>' +
    (detail ? '<span class="instructor">' + esc(trainer?.name) + ' · ' + esc(c.room) + '</span>' : '') +
    '</span></' +
    (interactive ? 'button' : 'div') +
    '>'
  );
}
function todaysClasses() {
  const list = db.classes
    .filter((x) => x.date === today && !x.cancelled)
    .sort((a, b) => a.time.localeCompare(b.time));
  return section(
    "Today's classes",
    '<div class="classStack">' +
      (list
        .slice(0, 3)
        .map((c) => classTile(c))
        .join('') || empty('No classes scheduled today')) +
      '</div>',
    link('View all', 'go:Classes'),
    'classesPanel',
  );
}
function recent(full = false) {
  const entries = owner() ? db.activity : related(db.activity, SELF);
  return (
    '<div class="recent">' +
    (entries
      .slice(0, full ? 60 : 5)
      .map((x) => {
        const m = member(x.member),
          text =
            x.area === 'Payments'
              ? 'green'
              : x.area === 'Attendance'
                ? 'purple'
                : x.area === 'Classes'
                  ? 'amber'
                  : 'blue';
        return row(
          person(m || { name: 'Former member' }, x.action, 35),
          '<span class="eventTag ' +
            text +
            '">' +
            esc(x.area) +
            '</span><time>' +
            esc(x.date === today ? x.time : displayDate(x.date, 'short')) +
            '</time>',
          m && owner() ? 'profile:' + m.id : '',
        );
      })
      .join('') || empty('No recent activity')) +
    '</div>'
  );
}
function statusPanel() {
  const groups = [
    ['Active', '#FF7138'],
    ['Expiring soon', '#F5A623'],
    ['Expired', '#758198'],
    ['Inactive', '#E84D4D'],
  ];
  let off = 0;
  const stats = groups.map(([name, color], i) => {
    const value = db.members.filter((m) =>
      i === 3 ? ['Inactive', 'Cancelled'].includes(status(m)) : name === status(m),
    ).length;
    const length = (value / Math.max(1, db.members.length)) * 100;
    const arc =
      '<circle cx="60" cy="60" r="50" fill="none" stroke="' +
      color +
      '" stroke-width="12" pathLength="100" stroke-dasharray="' +
      Math.max(0, length - 0.85) +
      ' 100" stroke-dashoffset="' +
      -off +
      '"/>';
    off += length;
    return {
      arc,
      legend: value
        ? '<button class="ringItem"' +
          act('members:' + name) +
          '><i style="background:' +
          color +
          '"></i>' +
          name +
          '<b>' +
          count(value) +
          '</b></button>'
        : '',
    };
  });
  return section(
    'Membership status',
    '<div class="ringwrap"><div class="ring"><svg viewBox="0 0 120 120">' +
      stats.map((g) => g.arc).join('') +
      '</svg><div><b>' +
      count(db.members.length) +
      '</b><small>Total</small></div></div><div class="ringLegend">' +
      stats.map((g) => g.legend).join('') +
      '</div></div>',
    link('Details', 'go:Memberships'),
    'statuspanel',
  );
}
const delta = (a, b) => (b ? +(((a - b) * 100) / b).toFixed(1) : null);
function welcome() {
  const first = (owner() ? db.gym.owner : selfMember().name).trim().split(/\s+/)[0];
  return `<section class="welcome"><div><small>${icon('Dumbbell', 16)} ${esc(db.gym.name)}</small><h2>Welcome back, ${esc(first)}<span>!</span></h2><p>${owner() ? 'Every check-in is a step toward a stronger community.' : 'One more rep. One step closer to your goal.'}</p></div></section>`;
}
function dashboard() {
  if (!owner()) return personal();
  if (role === 'staff') {
    const pages = navItems().filter(([n]) => n !== 'Dashboard');
    return (
      header('Dashboard') +
      card('<h2>' + esc(db.gym.name) + '</h2>' + note(accountUser().name + ' · ' + accountUser().role)) +
      (pages.length
        ? grid(
            pages
              .map(
                ([n, ic]) =>
                  '<button class="panel fact"' +
                  act('go:' + n) +
                  '>' +
                  icon(ic, 24) +
                  '<h3>' +
                  esc(n) +
                  '</h3></button>',
              )
              .join(''),
          )
        : empty('Ask the gym owner to assign access.'))
    );
  }
  const revenue = sum(paid().filter((x) => x.date >= month(0))),
    last = sum(paid().filter((x) => x.date >= month(-1) && x.date < month(0)));
  const checks = db.visits.filter((v) => v.date === today).length,
    yesterday = db.visits.filter((v) => v.date === shift(-1)).length;
  const growth = db.members.filter((x) => x.joined >= month(0)).length;
  const activeN = db.members.filter(active).length;
  const pendingRequests = db.requests.filter((r) => r.status === 'Pending').length;
  return (
    header(
      'Dashboard',
      '<span class="dateLabel">' +
        icon('CalendarDays', 17) +
        displayDate(today, 'day') +
        '</span>' +
        primary('Add member', 'editMember'),
    ) +
    welcome() +
    (pendingRequests
      ? card(
          row(
            pair('Membership requests', pendingRequests + ' awaiting review'),
            icon('ChevronRight'),
            'go:Memberships',
          ),
        )
      : '') +
    '<div class="metrics">' +
    metric(
      'Total members',
      count(db.members.length),
      delta(db.members.length, db.members.length - growth),
      0,
      'Users',
      'go:Members',
    ) +
    metric(
      'Active members',
      count(activeN),
      null,
      1,
      'BadgeCheck',
      'members:All active',
      'of ' + count(db.members.length) + (db.members.length === 1 ? ' member' : ' members'),
    ) +
    metric(
      "Today's check-ins",
      count(checks),
      delta(checks, yesterday),
      2,
      'ScanLine',
      'go:Attendance',
      'vs yesterday',
    ) +
    metric('Monthly revenue', money(revenue), delta(revenue, last), 3, 'Wallet', 'go:Payments') +
    '</div>' +
    '<div class="dashgrid">' +
    finance() +
    todaysClasses() +
    section('Recent activity', recent(), link('View all', 'activity'), 'recentPanel') +
    statusPanel() +
    '</div>' +
    facts([
      ['New members this month', growth, 'UserRoundPlus', 'members:New this month'],
      [
        'Monthly visits',
        count(db.visits.filter((v) => v.date >= month(0)).length),
        'CalendarCheck',
        'monthlyVisits',
      ],
      ['Pending payments', money(sum(due())), 'Clock3', 'pending'],
      [
        'Monthly expenses',
        money(sum(db.expenses.filter((e) => e.date >= month(0)))),
        'ReceiptText',
        'go:Expenses',
      ],
    ])
  );
}
function memberPass() {
  const m = selfMember(),
    p = plan(m.plan);
  return (
    '<section class="panel pass"><div class="passArt"></div><div class="panelhead"><h2>' +
    esc(db.gym.name) +
    '</h2>' +
    pill(status(m)) +
    '</div><h3>' +
    (isMonthly(m)
      ? esc(billingLabel(m)) + '</h3><p>Next fee · ' + nextBill(m)
      : esc(p?.name) +
        ' membership</h3><p>' +
        Math.max(0, days(m.expires)) +
        ' days left · Expires ' +
        displayDate(m.expires)) +
    '</p>' +
    btn(isMonthly(m) ? 'View billing' : 'View membership', 'go:My membership', 'IdCard') +
    '</section>'
  );
}
function personal() {
  const m = selfMember(),
    work = workout(SELF),
    activeChallenge = db.challenges.find((c) => c.until >= today && related(c.participants, SELF).length);
  return (
    header('Dashboard', primary('My QR code', 'qr', 'QrCode')) +
    welcome() +
    grid(
      [
        ['Workouts this month', work.month, 'Dumbbell', 'go:Attendance'],
        ['Current streak', work.streak + ' days', 'Flame', 'go:Attendance'],
        ['Pending balance', money(sum(due(SELF))), 'Wallet', 'go:Payments'],
        ['Reward points', count(balance(SELF)), 'Gift', 'go:My rewards'],
      ]
        .map(
          ([l, v, i, a], k) =>
            '<button class="panel fact"' +
            act(a) +
            '><div class="metric-label"><span class="kicon" style="--tone:' +
            colors[k] +
            '">' +
            icon(i) +
            '</span>' +
            l +
            '</div><b>' +
            v +
            '</b></button>',
        )
        .join(''),
      4,
    ) +
    '<div class="dashgrid memberGrid"><div class="stack">' +
    memberPass() +
    section('Weekly attendance', weekBars(SELF), link('View history', 'go:Attendance')) +
    '</div>' +
    todaysClasses() +
    section('Recent activity', recent(), link('View all', 'activity')) +
    section(
      'My challenges',
      activeChallenge ? challengeRow(activeChallenge) : empty('Join a challenge to start tracking.'),
      link('Browse', 'challenges'),
    ) +
    '</div>'
  );
}
function weekBars(id) {
  const dates = visits(id).map((v) => v.date);
  return (
    '<div class="week">' +
    Array.from({ length: 7 }, (_, i) => {
      const date = shift(i - 6),
        inGym = dates.includes(date);
      return (
        '<div><span class="' +
        (inGym ? 'inGym' : '') +
        '">' +
        (inGym ? icon('Check', 17) : icon('Minus', 17)) +
        '</span>' +
        asDate(date).toLocaleDateString('en-US', { weekday: 'short' }) +
        '</div>'
      );
    }).join('') +
    '</div>'
  );
}
