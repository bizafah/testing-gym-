'use strict';
let SELF = null,
  db = null;
const dateKey = (d) =>
  [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join(
    '-',
  );
let today = dateKey(new Date());
const asDate = (s) => new Date(s + 'T12:00:00');
function shift(n, from = today) {
  const d = asDate(from);
  d.setDate(d.getDate() + n);
  return dateKey(d);
}
function month(n, from = today) {
  const d = asDate(from);
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  return dateKey(d);
}
function extend(start, count) {
  const d = asDate(start),
    day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + Number(count));
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return dateKey(d);
}
const days = (end, start = today) => Math.round((asDate(end) - asDate(start)) / 86400000);
const displayDate = (s = today, style = 'medium') =>
  s
    ? asDate(s).toLocaleDateString(
        'en-US',
        style === 'day'
          ? { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }
          : style === 'month'
            ? { month: 'short' }
            : style === 'short'
              ? { month: 'short', day: 'numeric' }
              : { month: 'short', day: 'numeric', year: 'numeric' },
      )
    : '—';
const timeLabel = (t) =>
  t ? (+t.slice(0, 2) % 12 || 12) + t.slice(2, 5) + (+t.slice(0, 2) >= 12 ? ' PM' : ' AM') : '—';
const clock = () =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: db.gym.timezone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date());
const count = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const currency = () => db.gym.currency;
const money = (n) =>
  (n < 0 ? '−' : '') + (currency() === 'USD' ? '$' : currency() + ' ') + count(Math.abs(n));
const isMonthly = (m) => m && m.plan == null;
const billingLabel = (m) =>
  isMonthly(m)
    ? m.monthly_fee != null
      ? money(m.monthly_fee) + ' / month'
      : 'Monthly fee'
    : plan(m.plan)?.name || 'Plan';
const nextBill = (m) => (m.state === 'Active' ? displayDate(m.next_due) : 'Paused');
const billingDate = (m) => (isMonthly(m) ? nextBill(m) : displayDate(m.expires));
const sum = (list, f = (x) => +x.amount) => list.reduce((a, x) => a + f(x), 0);
const get = (items, id) => items.find((x) => x.id == id);
const classPics = ['Strength', 'Yoga', 'Cycling', 'Boxing'];
const roles = ['Trainer', 'Manager', 'Receptionist', 'Accountant'];
const permissions = ['Members', 'Payments', 'Attendance', 'Classes', 'Reports', 'Equipment', 'Rewards'];
const topics = ['Announcement', 'Membership expiry', 'Payment reminder', 'Membership renewal', 'Challenge'];
const member = (id) => get(db.members, id),
  plan = (id) => get(db.plans, id),
  selfMember = () => member(SELF);
function status(m) {
  if (isMonthly(m)) return m.state;
  return m.state !== 'Active'
    ? m.state
    : m.expires < today
      ? 'Expired'
      : days(m.expires) <= db.gym.days
        ? 'Expiring soon'
        : 'Active';
}
const active = (m) => m && ['Active', 'Expiring soon'].includes(status(m));
const related = (list, id) => list.filter((x) => x.member == id);
const paid = () => db.payments.filter((x) => x.status === 'Paid');
const due = (id) => db.payments.filter((x) => x.status === 'Pending' && (!id || x.member == id));
const balance = (id) => sum(related(db.points, id), (x) => +x.value);
const visits = (id) => related(db.visits, id);
const byDate = (a, b) => b.date.localeCompare(a.date);
const latest = (list) => [...list].sort(byDate);
function workout(id) {
  const dates = new Set(visits(id).map((v) => v.date));
  let streak = 0;
  const offset = dates.has(today) ? 0 : 1;
  while (dates.has(shift(-streak - offset))) streak++;
  return {
    streak,
    week: [...dates].filter((d) => d >= shift(-6)).length,
    month: [...dates].filter((d) => d >= month(0)).length,
  };
}
function refreshReminders() {
  for (const m of db.members) {
    if (
      db.gym.notifyExpiry &&
      status(m) === 'Expiring soon' &&
      !db.messages.some((x) => x.member === m.id && x.expires === m.expires)
    ) {
      db.messages.push({
        id: 'expiry-' + m.id + '-' + m.expires,
        title: 'Membership expiring soon',
        type: 'Membership expiry',
        body:
          'Your membership expires on ' +
          displayDate(m.expires) +
          '. Review your renewal options in My membership.',
        member: m.id,
        date: today,
        expires: m.expires,
        auto: true,
      });
    }
  }
  for (const p of due()) {
    if (db.gym.notifyPay && !db.messages.some((x) => x.payment === p.id))
      db.messages.push({
        id: 'due-' + p.id,
        title: 'Payment reminder',
        type: 'Payment reminder',
        body: money(p.amount) + ' is outstanding for ' + p.label + '.',
        member: p.member,
        date: today,
        payment: p.id,
        auto: true,
      });
  }
}
