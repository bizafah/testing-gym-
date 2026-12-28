'use strict';
const glassRoot = document.documentElement;
function applyGlass(style) {
  const opal = style !== 'violet';
  glassRoot.dataset.glass = opal ? 'opal' : 'violet';
  document.querySelector('meta[name="theme-color"]').content = opal ? '#F5F7FC' : '#101B35';
  const toggle = document.querySelector('.glassMode');
  if (toggle) {
    toggle.title = opal ? 'Switch to dark mode' : 'Switch to light mode';
    toggle.setAttribute('aria-label', toggle.title);
  }
}
function glassToggle() {
  const title = glassRoot.dataset.glass === 'opal' ? 'Switch to dark mode' : 'Switch to light mode';
  return (
    '<button type="button" class="glassMode" data-do="glass" title="' +
    title +
    '" aria-label="' +
    title +
    '"><svg class="sun" width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-linecap="round" stroke-width="1.75" aria-hidden="true"><circle cx="12" cy="12" r="4.3"/><path d="M12 1.5v2.3m0 16.4v2.3M1.5 12h2.3m16.4 0h2.3M4.5 4.5l1.6 1.6m11.8 11.8 1.6 1.6m0-15-1.6 1.6M6.1 17.9l-1.6 1.6"/></svg><svg class="moon" width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M20.7 14.2A9.1 9.1 0 0 1 9.8 3.3a9.1 9.1 0 1 0 10.9 10.9Z"/></svg></button>'
  );
}
try {
  applyGlass(localStorage.getItem('repflow-glass'));
} catch {
  applyGlass('opal');
}

const baseActions = {
  glass() {
    applyGlass(glassRoot.dataset.glass === 'opal' ? 'violet' : 'opal');
    try {
      localStorage.setItem('repflow-glass', glassRoot.dataset.glass);
    } catch {}
  },
  toggleNav() {
    document.body.classList.toggle(
      matchMedia('(max-width:900px)').matches
        ? 'openNav'
        : matchMedia('(max-width:1080px)').matches
          ? 'expand'
          : 'mini',
    );
  },
  hideNav() {
    document.body.classList.remove('openNav');
  },
  search,
  close: closeModal,
  go,
  reload: () => loadDashboard(),
  signout: signOut,
  members(s) {
    go('Members', { filter: s });
  },
  pending() {
    go('Payments', { filter: 'Pending' });
  },
  monthlyVisits() {
    go('Attendance', { range: 'Monthly' });
  },
  challenges() {
    go('My rewards', { tab: 'Challenges' });
  },
  tab(t) {
    tab = t;
    pageNum = 0;
    query = '';
    filter = '';
    renderPage();
  },
  pgn(n) {
    pageNum += +n;
    renderPage();
  },
  activity() {
    modal('Recent activity', recent(true), true);
  },
  account() {
    const settings = isAdmin() ? 'Settings' : 'My profile';
    modal(
      'My account',
      person(accountUser(), db.gym.name, 52) +
        note(role === 'member' ? formatMemberId(selfMember().loginId) : authEmail) +
        (role !== 'staff' ? row(icon('User') + settings, icon('ChevronRight'), 'go:' + settings) : '') +
        row(icon('KeyRound') + 'Change password', icon('ChevronRight'), 'password') +
        row(icon('LogOut') + 'Sign out', icon('ChevronRight'), 'signout'),
    );
  },
  alerts() {
    const alerts = owner() ? db.activity : myMessages();
    return commit('read', { items: alerts.slice(0, 5000).map((m) => role + m.id) }, '', () => {
      if (!owner()) return go('Notifications');
      modal(
        'Notifications',
        row(
          pair(due().length + ' pending payments', money(sum(due())) + ' outstanding'),
          icon('ChevronRight'),
          'pending',
        ) +
          row(
            pair(
              db.members.filter((m) => status(m) === 'Expiring soon').length + ' memberships expiring soon',
              'Next ' + db.gym.days + ' days',
            ),
            icon('ChevronRight'),
            'members:Expiring soon',
          ) +
          '<h3>Recent activity</h3>' +
          recent(),
        true,
      );
    });
  },
};
function go(name, opts = {}) {
  if (!navItems().some(([n]) => n === name)) return;
  page = name;
  query = '';
  tab = opts.tab || '';
  filter = opts.filter || '';
  pageNum = 0;
  attDate = today;
  attRange = opts.range || (name === 'Attendance' && role === 'member' ? 'Monthly' : 'Daily');
  profileTab = '';
  closeModal();
  baseActions.hideNav();
  render();
  window.scrollTo(0, 0);
  const selected = $('.navbtn.selected');
  if (
    selected &&
    selected.getBoundingClientRect().bottom > $('nav').getBoundingClientRect().bottom &&
    selected.closest('nav')
  )
    selected.scrollIntoView({ block: 'nearest' });
}
function render() {
  const scroll = $('nav')?.scrollTop || 0;
  $('#app').innerHTML = shell();
  $('nav').scrollTop = scroll;
  renderPage();
}
function renderPage() {
  const pages = {
    Dashboard: dashboard,
    ...(typeof managementPages === 'undefined' ? {} : managementPages),
    ...(typeof engagementPages === 'undefined' ? {} : engagementPages),
  };
  const reminder =
    role === 'member' && selfMember()?.starter && (page === 'Dashboard' || page === 'My profile')
      ? '<div class="starterNotice"><span>Your starting password is still in use. Choose a private password to protect your account.</span>' +
        link('Change password', 'password') +
        '</div>'
      : '';
  $('#content').innerHTML = reminder + pages[page]();
  document.title = page + ' · ' + db.gym.name;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-do]');
  if (!b || !db || saving) return;
  const [name, ...args] = b.dataset.do.split(':');
  const handler = baseActions[name] || managementActions[name] || engagementActions[name];
  if (handler) handler(...args);
});
dialog.addEventListener('click', (e) => {
  if (e.target === dialog) {
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeModal();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') baseActions.hideNav();
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (db && !dialog.open && !saving) search();
  }
});
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'globalSearch') $('#results').innerHTML = searchResults(t.value);
  if (t.id === 'filterSearch') {
    const pos = t.selectionStart;
    query = t.value;
    pageNum = 0;
    renderPage();
    const input = $('#filterSearch');
    input.focus({ preventScroll: true });
    input.setSelectionRange(pos, pos);
  }
});
document.addEventListener('change', (e) => {
  const { id, value } = e.target;
  if (id === 'period') {
    period = value;
    $('.finance').outerHTML = finance();
    return;
  }
  if (id === 'filter') filter = value;
  else if (id === 'attRange') attRange = value;
  else if (id === 'attDate') attDate = value || today;
  else if (id === 'reportRange') reportRange = value;
  else return;
  pageNum = 0;
  renderPage();
});
