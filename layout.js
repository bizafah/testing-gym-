'use strict';
const $ = (q) => document.querySelector(q),
  dialog = $('#dialog');
const navs = {
  owner: [
    [
      'Overview',
      ['Dashboard', 'LayoutDashboard'],
      ['Members', 'Users'],
      ['Memberships', 'IdCard'],
      ['Attendance', 'ScanLine'],
      ['Classes', 'CalendarDays'],
    ],
    [
      'Management',
      ['Payments', 'Wallet'],
      ['Expenses', 'ReceiptText'],
      ['Staff', 'UserCog'],
      ['Equipment', 'Dumbbell'],
      ['Reports', 'ChartNoAxesCombined'],
    ],
    ['Engagement', ['Rewards', 'Gift'], ['Discounts', 'TicketPercent'], ['Announcements', 'Megaphone']],
  ],
  member: [
    [
      'Overview',
      ['Dashboard', 'LayoutDashboard'],
      ['My membership', 'IdCard'],
      ['Attendance', 'ScanLine'],
      ['Classes', 'CalendarDays'],
      ['Payments', 'Wallet'],
      ['My progress', 'Activity'],
    ],
    ['Engagement', ['My rewards', 'Gift'], ['Discounts', 'TicketPercent'], ['Notifications', 'Bell']],
    ['Account', ['My profile', 'CircleUserRound']],
  ],
};
let role = 'owner',
  page = 'Dashboard',
  tab = '',
  query = '',
  filter = '',
  period = 'Last 12 months',
  pageNum = 0,
  focusId = 0,
  attDate = today,
  attRange = 'Daily',
  reportRange = 'This month',
  profileTab = '',
  modalSubmit,
  customRender = null;
// Management screens are shared by the owner and authorized staff.
const owner = () => role !== 'member',
  isAdmin = () => role === 'owner';
const can = (area) => isAdmin() || (role === 'staff' && db.permissions.includes(area));
const staffNav = { Memberships: 'Members', Expenses: 'Payments', Discounts: 'Rewards' };
function staffNavigation() {
  return navs.owner
    .map(([title, ...items]) => [
      title,
      ...items.filter(([page]) => page === 'Dashboard' || can(staffNav[page] || page)),
    ])
    .filter((g) => g.length > 1);
}
const navItems = () =>
  navs[role].flatMap((g) => g.slice(1)).concat(isAdmin() ? [['Settings', 'Settings']] : []);
const accountUser = () =>
  isAdmin()
    ? { name: db.gym.owner, photo: db.gym.photo }
    : role === 'staff'
      ? get(db.staff, db.staffId)
      : selfMember();
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const icon = (n, size = 18) =>
  '<svg class="ico" width="' +
  size +
  '" height="' +
  size +
  '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  (symbols[n] || symbols.Activity) +
  '</svg>';
const act = (a) => (a ? ' data-do="' + esc(a) + '"' : '');
function btn(label, a, ic = '', cls = 'btn', extra = '') {
  return (
    '<button type="button" class="' +
    cls +
    '"' +
    act(a) +
    ' ' +
    extra +
    '>' +
    (ic ? icon(ic, 17) : '') +
    esc(label) +
    '</button>'
  );
}
const primary = (l, a, i = 'Plus') => btn(l, a, i, 'btn primary'),
  link = (l, a) => btn(l, a, '', 'link'),
  ib = (title, i, a, cl = '') =>
    btn('', a, i, 'iconbtn ' + cl, 'title="' + esc(title) + '" aria-label="' + esc(title) + '"');
const section = (title, body, aux = '', cs = '') =>
  '<section class="panel ' +
  cs +
  '"><div class="panelhead"><h2>' +
  esc(title) +
  '</h2>' +
  aux +
  '</div>' +
  body +
  '</section>';
const row = (main, end = '', a = '', cl = '') =>
  '<' +
  (a ? 'button type="button"' : 'div') +
  ' class="line ' +
  cl +
  '"' +
  act(a) +
  '><div class="lineMain">' +
  main +
  '</div>' +
  end +
  '</' +
  (a ? 'button' : 'div') +
  '>';
const pair = (title, sub = '') =>
  '<div class="pair"><strong>' +
  esc(title) +
  '</strong>' +
  (sub !== '' ? '<small>' + esc(sub) + '</small>' : '') +
  '</div>';
function avatar(m, size = 36) {
  const source = m?.photo;
  return (
    '<span class="avatar" style="width:' +
    size +
    'px;height:' +
    size +
    'px">' +
    (source !== '' && source != null
      ? '<img src="' + (typeof source === 'number' ? photos['face' + source] : esc(source)) + '" alt="">'
      : esc(
          (m?.name || 'Member')
            .split(' ')
            .slice(0, 2)
            .map((n) => n[0])
            .join('')
            .toUpperCase(),
        )) +
    '</span>'
  );
}
const person = (m, sub = '', size = 36) =>
  '<span class="person">' + avatar(m, size) + pair(m?.name || 'Former member', sub) + '</span>';
const personLink = (id, sub = '') =>
  !can('Members') || !member(id)
    ? person(member(id), sub)
    : '<button class="personlink"' + act('profile:' + id) + '>' + person(member(id), sub) + '</button>';
const group = (content) => '<div class="group">' + content + '</div>';
const note = (t) => '<p class="note">' + esc(t) + '</p>';
const muted = (t) => '<span class="muted">' + esc(t) + '</span>';
const empty = (t = 'No records to show') => '<div class="empty">' + icon('Inbox', 25) + esc(t) + '</div>';
const details = (items) =>
  '<div class="details">' +
  items
    .map(([key, val]) => '<div><small>' + esc(key) + '</small><div>' + esc(val || '—') + '</div></div>')
    .join('') +
  '</div>';
const pill = (txt, cl = '') =>
  '<span class="pill ' +
  (cl ||
    (/^(Active|Paid|Excellent|Approved|Completed|Checked in|Available|Good|Joined|Redeemed|Used|Success)$/.test(
      txt,
    )
      ? 'green'
      : /Pending|Expiring|service|Awaiting/.test(txt)
        ? 'amber'
        : /Expired|Inactive|Cancelled|Rejected|Out of order|Deactivated/.test(txt)
          ? 'red'
          : 'purple')) +
  '">' +
  esc(txt) +
  '</span>';
function options(values, v) {
  return values
    .map((item) => {
      const [value, label] = Array.isArray(item) ? item : [item, item];
      return (
        '<option value="' +
        esc(value) +
        '"' +
        (String(value) === String(v) ? ' selected' : '') +
        '>' +
        esc(label) +
        '</option>'
      );
    })
    .join('');
}
const select = (id, opts, v, label = id, cl = '') =>
  '<select aria-label="' +
  esc(label) +
  '" id="' +
  id +
  '" class="' +
  cl +
  '">' +
  options(opts, v) +
  '</select>';
function header(title, actions = '', sub = '') {
  return (
    '<header class="pagehead"><div><h1>' +
    esc(title) +
    '</h1>' +
    (sub ? '<p>' + esc(sub) + '</p>' : '') +
    '</div>' +
    group(actions) +
    '</header>'
  );
}
const grid = (content, n = 3) => '<div class="grid cols' + n + '">' + content + '</div>';
const facts = (items) =>
  grid(
    items
      .map(
        ([l, v, ic, a]) =>
          '<' +
          (a ? 'button' : 'div') +
          ' class="panel fact"' +
          act(a) +
          '><div class="metric-label">' +
          icon(ic || 'Activity', 18) +
          esc(l) +
          '</div><b>' +
          esc(v) +
          '</b></' +
          (a ? 'button' : 'div') +
          '>',
      )
      .join(''),
    items.length,
  );
const tabs = (names) =>
  '<div class="tabs">' +
  names.map((n) => btn(n, 'tab:' + n, '', (tab || names[0]) === n ? 'selected' : '')).join('') +
  '</div>';
const pager = (total, n = 12) =>
  total > n
    ? '<div class="pager"><span>' +
      count(pageNum * n + 1) +
      '–' +
      count(Math.min((pageNum + 1) * n, total)) +
      ' of ' +
      count(total) +
      '</span>' +
      group(
        (pageNum ? ib('Previous page', 'ChevronLeft', 'pgn:-1') : '') +
          ((pageNum + 1) * n < total ? ib('Next page', 'ChevronRight', 'pgn:1') : ''),
      ) +
      '</div>'
    : '';
function table(head, rows, emptyText = 'No matching records') {
  if (!rows.length) return empty(emptyText);
  return (
    '<div class="tableScroll"><table class="' +
    (head.length >= 4 ? 'responsiveTable' : '') +
    '"><thead><tr>' +
    head.map((t) => '<th>' + esc(t) + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows
      .map(
        (r) =>
          '<tr>' + r.map((c, i) => '<td data-label="' + esc(head[i]) + '">' + c + '</td>').join('') + '</tr>',
      )
      .join('') +
    '</tbody></table></div>'
  );
}
function dataTable(head, items, renderRow, emptyText, limit = 12) {
  if (pageNum * limit >= items.length) pageNum = 0;
  return (
    table(head, items.slice(pageNum * limit, pageNum * limit + limit).map(renderRow), emptyText) +
    pager(items.length, limit)
  );
}
function toolsRow(title, extra = '', search = '') {
  return (
    '<div class="toolbar">' +
    (title ? '<h2>' + esc(title) + '</h2>' : '') +
    group(
      (search
        ? '<label class="searchbox">' +
          icon('Search') +
          '<input id="filterSearch" placeholder="' +
          esc(search) +
          '" aria-label="' +
          esc(search) +
          '" value="' +
          esc(query) +
          '"></label>'
        : '') + extra,
    ) +
    '</div>'
  );
}
const card = (body) => '<section class="panel pad">' + body + '</section>';
const progress = (value, max) =>
  '<div class="track"><i style="width:' + Math.min(100, (100 * value) / Math.max(max, 1)) + '%"></i></div>';
let toastTimer;
function toast(text) {
  clearTimeout(toastTimer);
  $('#toast').textContent = text;
  $('#toast').className = 'show';
  toastTimer = setTimeout(() => ($('#toast').className = ''), 3600);
}
function closeModal() {
  stopAttendanceCamera();
  if (dialog.open) dialog.close();
  dialog.innerHTML = '';
  modalSubmit = null;
}
function modal(title, body, wide = false) {
  stopAttendanceCamera();
  modalSubmit = null;
  dialog.className = wide ? 'wide' : '';
  dialog.innerHTML =
    '<div class="modalhead"><h2 id="modalTitle">' +
    esc(title) +
    '</h2>' +
    ib('Close', 'X', 'close') +
    '</div><div class="modalbody">' +
    body +
    '</div>';
  dialog.setAttribute('aria-labelledby', 'modalTitle');
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  const el = dialog.querySelector('[autofocus]');
  if (el) el.focus();
}
function confirmBox(title, text, confirm, callback, danger = false) {
  form(title, [note(text)], confirm, callback, '', false, danger);
}
function fields(list) {
  return list
    .map((item) => {
      if (!Array.isArray(item)) return item;
      let [key, label, type = 'text', value = '', extra = '', full = false] = item;
      if (type === 'check')
        return (
          '<label class="check"><input type="checkbox" name="' +
          key +
          '" ' +
          (value ? 'checked' : '') +
          '>' +
          esc(label) +
          '</label>'
        );
      const common =
        'name="' +
        key +
        '" ' +
        (extra.includes('optional') ? '' : 'required ') +
        extra.replace('optional', '');
      const control = Array.isArray(type)
        ? '<select ' + common + '>' + options(type, value) + '</select>'
        : type === 'textarea'
          ? '<textarea ' + common + '>' + esc(value) + '</textarea>'
          : type === 'photo'
            ? '<input type="file" accept="image/jpeg,image/png,image/webp" name="' + key + '">'
            : type === 'member'
              ? '<input ' +
                common +
                ' list="pickMembers" placeholder="Search by name or ID" autocomplete="off" value="' +
                esc(value ? memberText(member(value)) : '') +
                '"><datalist id="pickMembers">' +
                db.members.map((m) => '<option value="' + esc(memberText(m)) + '"></option>').join('') +
                '</datalist>'
              : '<input type="' +
                type +
                '" ' +
                common +
                ' value="' +
                esc(value) +
                '" ' +
                (type === 'number' && !extra.includes('min=') ? 'min="0" step="0.01"' : '') +
                '>';
      return (
        '<label class="field ' +
        (full || ['member', 'photo', 'textarea'].includes(type) ? 'full' : '') +
        '">' +
        esc(label) +
        control +
        '</label>'
      );
    })
    .join('');
}
const formatMemberId = (id) =>
  String(id || '')
    .match(/.{1,4}/g)
    ?.join('-') || '';
const memberText = (m) => (m ? m.name + ' · #' + m.id : '');
function paymentMemberList(id) {
  const names = new Set();
  const repeated = new Set();
  for (const member of db.members) {
    const name = member.name.trim().toLowerCase();
    if (names.has(name)) repeated.add(name);
    names.add(name);
  }
  const options = [['', 'Select a member']];
  const sorted = [...db.members].sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
  for (const member of sorted) {
    const phone = member.phone?.replace(/\D/g, '');
    const duplicate = repeated.has(member.name.trim().toLowerCase());
    const suffix = member.loginId ? 'ID ending ' + member.loginId.slice(-4) : '#' + member.id;
    const hint = duplicate && phone ? ' · Phone ending ' + phone.slice(-4) : '';
    options.push([member.id, member.name + hint + ' · ' + suffix]);
  }
  return ['member', 'Member', options, id || '', '', true];
}
const memberField = (id = 0) => ['member', 'Member', 'member', id];
function form(title, list, submit, callback, intro = '', wide = false, danger = false) {
  modal(
    title,
    '<form id="editor">' +
      intro +
      '<div class="fields">' +
      fields(list) +
      '</div><div class="error" role="alert"></div><div class="footer">' +
      btn('Cancel', 'close') +
      '<button type="submit" class="btn ' +
      (danger ? 'danger' : 'primary') +
      '">' +
      esc(submit) +
      '</button></div></form>',
    wide,
  );
  modalSubmit = callback;
}
async function readPhoto(file) {
  const img = await createImageBitmap(file),
    canvas = document.createElement('canvas'),
    ctx = canvas.getContext('2d'),
    side = Math.min(img.width, img.height);
  canvas.width = canvas.height = 240;
  ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 240, 240);
  return canvas.toDataURL('image/webp', 0.85);
}
dialog.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!modalSubmit || saving) return;
  const f = e.target,
    submit = modalSubmit,
    d = {};
  f.querySelector('button[type=submit]').disabled = true;
  try {
    for (const input of f.elements) {
      if (!input.name || input.disabled) continue;
      let val = input.type === 'password' ? input.value : input.value.trim();
      if (input.type === 'file') {
        if (!input.files.length) continue;
        val = await readPhoto(input.files[0]);
      } else if (input.type === 'checkbox') val = input.checked;
      else if (input.type === 'number') val = +val;
      else if (input.getAttribute('list') === 'pickMembers') {
        let found = db.members.find(
          (m) => m.id == val || m.name.toLowerCase() === val.toLowerCase() || memberText(m) === val,
        );
        if (!found) throw Error('Select a member from the list.');
        val = found.id;
      } else if (input.required && !val) throw Error('Fill in all required fields.');
      d[input.name] = val;
    }
    if (modalSubmit === submit) await submit(d);
  } catch (err) {
    f.querySelector('.error').textContent = err.message || 'Check the selected values.';
  } finally {
    f.querySelector('button[type=submit]').disabled = false;
  }
});
function csv(title, rows) {
  const quote = (value) => {
    let v = String(value ?? '');
    return '"' + (/^[=+@-]/.test(v) ? "'" : '') + v.replaceAll('"', '""') + '"';
  };
  const blob = new Blob(['\ufeff' + rows.map((r) => r.map(quote).join(',')).join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  download(title + '-' + today + '.csv', blob);
  toast('CSV exported');
}
function download(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function searchResults(q = '') {
  const matches = (t) => t.toLowerCase().includes(q.trim().toLowerCase());
  const pages = navItems().filter(([t]) => matches(t));
  const people =
    can('Members') && q
      ? db.members
          .filter((m) =>
            matches(
              memberText(m) + ' ' + m.phone + ' ' + formatMemberId(m.loginId) + ' ' + (m.loginId || ''),
            ),
          )
          .slice(0, 5)
      : [];
  const classes = q ? db.classes.filter((c) => matches(c.title)).slice(0, 3) : [];
  return (
    pages
      .slice(0, 7)
      .map(([n, i]) => row(icon(i) + esc(n), icon('ChevronRight', 16), 'go:' + n))
      .join('') +
      people.map((m) => row(person(m, '#' + m.id), pill(status(m)), 'profile:' + m.id)).join('') +
      classes
        .map((c) => row(pair(c.title, displayDate(c.date)), icon('CalendarDays'), 'class:' + c.id))
        .join('') || empty('No results found')
  );
}
function search() {
  modal(
    'Search',
    '<label class="searchbox large">' +
      icon('Search') +
      '<input autofocus id="globalSearch" placeholder="' +
      (owner() ? 'Search members, classes or pages' : 'Search classes or pages') +
      '"></label><div id="results">' +
      searchResults() +
      '</div>',
  );
}
const myMessages = () => db.messages.filter((m) => !+m.member || m.member == SELF);
function unread() {
  return (owner() ? db.activity : myMessages()).some(
    (m) => !db.read.includes(role + (m.id || m.action + m.time + m.member)),
  );
}
function shell() {
  const user = accountUser();
  const navBtn = ([name, ic]) =>
    '<button class="navbtn ' +
    (page === name ? 'selected' : '') +
    '" ' +
    (page === name ? 'aria-current="page"' : '') +
    act('go:' + name) +
    ' title="' +
    esc(name === 'My membership' && isMonthly(selfMember()) ? 'My billing' : name) +
    '">' +
    icon(ic, 19) +
    '<span>' +
    esc(name === 'My membership' && isMonthly(selfMember()) ? 'My billing' : name) +
    '</span></button>';
  return (
    '<div class="shade" data-do="hideNav"></div><aside><div class="brand"><img alt="" src="' +
    (esc(db.gym.logo) ||
      'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNDQiIGhlaWdodD0iMzYiIHZpZXdCb3g9IjAgMCA0NCAzNiIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48ZGVmcz48bGluZWFyR3JhZGllbnQgaWQ9ImEiIHgxPSIwIiB5MT0iMSIgeDI9IjEiIHkyPSIwIj48c3RvcCBzdG9wLWNvbG9yPSIjZmY3MTM4Ii8+PHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSIjZmY5MjU5Ii8+PC9saW5lYXJHcmFkaWVudD48L2RlZnM+PGcgZmlsbD0idXJsKCNhKSIgdHJhbnNmb3JtPSJza2V3WCgtMTgpIj48cmVjdCB4PSI5IiB5PSIxMCIgd2lkdGg9IjkiIGhlaWdodD0iMjIiIHJ4PSIyIi8+PHJlY3QgeD0iMjEiIHk9IjMiIHdpZHRoPSI5IiBoZWlnaHQ9IjI5IiByeD0iMiIvPjxyZWN0IHg9IjMzIiB5PSIzIiB3aWR0aD0iOSIgaGVpZ2h0PSIyMiIgcng9IjIiLz48L2c+PC9zdmc+Cg==') +
    '"><strong>Repflow</strong>' +
    ib('Close navigation', 'X', 'hideNav', 'mobile') +
    '</div><nav>' +
    navs[role]
      .map(
        ([title, ...items]) =>
          '<div class="navgroup"><div class="navtitle">' +
          title +
          '</div>' +
          items.map(navBtn).join('') +
          '</div>',
      )
      .join('') +
    '</nav><div class="navfoot">' +
    (isAdmin() ? navBtn(['Settings', 'Settings']) : '') +
    '</div></aside>' +
    '<div class="shell"><div class="topbar"><div class="topLeft">' +
    ib('Toggle navigation', 'PanelLeft', 'toggleNav', 'toggleNav') +
    '<span class="vert"></span><button class="topSearch" data-do="search" aria-label="Search">' +
    icon('Search', 19) +
    '<span>Search anything...</span><kbd>' +
    (/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K') +
    '</kbd></button></div><div class="topRight">' +
    ib('Refresh data', 'RefreshCw', 'reload') +
    glassToggle() +
    (role === 'staff' ? '' : ib('Notifications', 'Bell', 'alerts', unread() ? 'bell unread' : 'bell')) +
    '<span class="vert"></span><button class="account" data-do="account" aria-label="Account menu">' +
    person(user, isAdmin() ? 'Gym owner' : role === 'staff' ? user.role : 'Member', 37) +
    icon('ChevronDown', 16) +
    '</button></div></div><main id="content"></main></div>'
  );
}
