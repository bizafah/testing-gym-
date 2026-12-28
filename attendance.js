'use strict';

// The wall poster carries the gym's check-in link. It never contains a member login.
const gymScanPattern = /^#gym-checkin=([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/;
function takeGymScan() {
  const match = location.hash.match(gymScanPattern);
  if (!match) return '';
  history.replaceState(history.state, '', location.pathname + location.search);
  return match[1];
}
let pendingGymScan = takeGymScan();
function openScannedLink() {
  if (!pendingGymScan || !db || role !== 'member') return;
  const code = pendingGymScan;
  pendingGymScan = '';
  confirmGymScan(code);
}
window.addEventListener('hashchange', () => {
  const code = takeGymScan();
  if (!code || !project || saving) return;
  if (db && owner()) return toast('Use a member login on your phone to check in.');
  pendingGymScan = code;
  if (db) openScannedLink();
  else if (!userId) showAccount('member');
});

function gymPoster() {
  if (!can('Attendance') || !db.gym.allowQR || !db.gym.attendanceKey) return;
  const url = location.origin + '/#gym-checkin=' + db.gym.attendanceKey;
  const matrix = new QRCode(0, 0); // Medium error correction for printing.
  matrix.addData(url);
  matrix.make();
  const size = matrix.getModuleCount();
  let cells = '';
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (matrix.isDark(y, x)) cells += 'M' + x + ' ' + y + 'h1v1h-1z';
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Gym check-in QR code"
    viewBox="-4 -4 ${size + 8} ${size + 8}" width="900" height="900" shape-rendering="crispEdges">
    <rect x="-4" y="-4" width="${size + 8}" height="${size + 8}" fill="#fff"/>
    <path d="${cells}" fill="#000"/></svg>`;
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  modal(
    'Gym QR code',
    `<article class="wallPoster">
       <div class="gymLabel">${esc(db.gym.name)}</div>
       <h2>Scan to check in</h2>
       <div id="posterCode">${svg}</div>
       <p>Open your phone camera or tap <strong>Scan gym QR</strong> in the app.</p>
       <p>Sign in as a member and confirm your check-in.</p>
       <small>${esc(location.host)}</small>
     </article>
     <div class="posterControls">
       ${local ? '<p class="qrWarning">Local preview only. Open your live gym website before printing a code for phones.</p>' : ''}
       <div class="group">${btn('Save QR', 'saveGymQR', 'Download')}${primary('Print poster', 'printGymQR', 'QrCode')}</div>
       ${isAdmin() ? link('Replace QR code', 'rotateGymQR') : ''}
     </div>`,
  );
  dialog.classList.add('posterDialog');
}
function replaceGymCode() {
  if (!isAdmin()) return;
  confirmBox(
    'Replace gym QR code',
    'All copies of the current code will stop working. Print and display the new poster after replacing it. Existing attendance will stay in place.',
    'Replace code',
    () => commit('rotateAttendance', {}, 'Gym QR code replaced', gymPoster),
    true,
  );
}
function memberAttendanceAction() {
  const todayVisits = visits(SELF).filter((visit) => visit.date === today);
  const open = todayVisits.find((visit) => !visit.end);
  if (open) return primary('Check out', 'myCheckout:' + open.id, 'LogOut');
  if (todayVisits.length) return btn('Attended today', 'calendarDay:' + today, 'CircleCheck');
  if (!db.gym.allowQR) return '<span class="attendanceHint">Check in at the front desk</span>';
  return primary('Scan gym QR', 'scanGym', 'ScanLine');
}
function confirmGymScan(code) {
  if (!db || role !== 'member') return;
  if (!db.gym.allowQR) return toast('QR check-in is off. Ask the front desk for help.');
  go('Attendance');
  form(
    'Confirm check-in',
    [
      person(selfMember(), db.gym.name, 46),
      note('Confirm that you are at the gym. Each day counts once, even if you scan again.'),
    ],
    'Check in',
    () =>
      commit('qrCheckin', { code }, '', (_, result) => {
        go('Attendance');
        const visit = visits(SELF).find((v) => v.date === today);
        const message =
          result.attendanceStatus === 'already' ? 'Already recorded today' : 'Attendance recorded';
        modal(
          message,
          '<div class="scanSuccess">' +
            icon('CircleCheck', 46) +
            '<h3>' +
            esc(selfMember().name) +
            '</h3><p>' +
            displayDate(today) +
            ' · ' +
            timeLabel(visit?.start) +
            '</p>' +
            primary('View calendar', 'close', 'CalendarDays') +
            '</div>',
        );
      }),
  );
}
function myCheckout(id) {
  if (role !== 'member') return;
  const visit = visits(SELF).find((v) => v.id == id && v.date === today && !v.end);
  if (!visit) return;
  confirmBox(
    'Check out',
    'End the visit you started at ' + timeLabel(visit.start) + '? Your attendance will stay on the calendar.',
    'Check out',
    () => commit('selfCheckout', { visit: visit.id }, 'Checked out'),
  );
}

// Video and decoded frames stay on the device. Dispose the stream even when
// permission arrives after the member has dismissed the scanner.
let attendanceCamera;
function stopAttendanceCamera() {
  const current = attendanceCamera;
  if (!current) return;
  attendanceCamera = null;
  clearTimeout(current.timer);
  current.stream?.getTracks().forEach((track) => track.stop());
  current.video.srcObject = null;
}
function scannerNotice(text) {
  stopAttendanceCamera();
  modal(
    'Scan gym QR',
    '<div class="cameraHelp">' +
      icon('Camera', 32) +
      '<p>' +
      esc(text) +
      '</p>' +
      note(
        'You can also scan the poster with your phone’s regular camera and open the link, or ask the front desk for help.',
      ) +
      btn('Try again', 'scanGym', 'RefreshCw') +
      '</div>',
  );
}
dialog.addEventListener('close', () => {
  if (!dialog.open) stopAttendanceCamera();
});
window.addEventListener('pagehide', stopAttendanceCamera);
document.addEventListener('visibilitychange', () => {
  if (document.hidden && attendanceCamera) scannerNotice('Camera paused while you were away.');
});
async function scanGym() {
  if (role !== 'member' || !db.gym.allowQR) return;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
    return scannerNotice('Open this gym’s HTTPS website in your phone browser to use the camera.');
  modal(
    'Scan gym QR',
    '<div class="scanFrame"><video muted playsinline autoplay aria-label="Live camera preview"></video><div></div></div>' +
      '<p id="scanProgress" role="status">Allow camera access, then center the gym QR code.</p>' +
      '<div class="footer">' +
      btn('Cancel', 'close') +
      '</div>',
  );
  const current = { video: dialog.querySelector('video') };
  attendanceCamera = current;
  const video = current.video;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
      audio: false,
    });
    if (attendanceCamera !== current) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    current.stream = stream;
    stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (attendanceCamera === current) scannerNotice('The camera stopped.');
    });
    video.srcObject = stream;
    video.muted = true;
    await Promise.all([video.play(), import('./jsQR.js')]);
    if (attendanceCamera !== current) return;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const progress = $('#scanProgress');
    progress.textContent = 'Hold still with the whole QR code inside the frame.';
    function readFrame() {
      if (attendanceCamera !== current || !dialog.open) return;
      if (video.readyState >= 2 && video.videoWidth && video.videoHeight) {
        try {
          const side = Math.min(video.videoWidth, video.videoHeight);
          const n = Math.min(720, side);
          if (canvas.width !== n) canvas.width = canvas.height = n;
          context.drawImage(
            video,
            (video.videoWidth - side) / 2,
            (video.videoHeight - side) / 2,
            side,
            side,
            0,
            0,
            n,
            n,
          );
          const match = window.jsQR(context.getImageData(0, 0, n, n).data, n, n, {
            inversionAttempts: 'dontInvert',
          });
          if (match) {
            let link;
            try {
              link = new URL(match.data);
            } catch {}
            const code = link?.hash.match(gymScanPattern)?.[1];
            if (
              !code ||
              link.origin !== location.origin ||
              link.pathname !== '/' ||
              link.search ||
              link.username ||
              link.password
            ) {
              progress.textContent =
                'Use the QR code displayed by this gym. Other codes cannot check you in.';
            } else {
              stopAttendanceCamera();
              confirmGymScan(code);
              return;
            }
          }
        } catch {
          return scannerNotice('The picture could not be read.');
        }
      }
      current.timer = setTimeout(readFrame, 180);
    }
    readFrame();
  } catch (err) {
    if (attendanceCamera !== current) return;
    scannerNotice(
      err.name === 'NotAllowedError'
        ? 'Camera access is blocked. Allow camera access for this website in your browser settings.'
        : 'The camera is unavailable. Close other apps using it and try again.',
    );
  }
}

function calendarStatus(day, attended, member) {
  if (attended) return 'present';
  if (day > today || day < member.joined || (member.expires && day > shift(db.gym.grace, member.expires)))
    return 'neutral';
  return day === today ? 'waiting' : 'absent';
}
function attendanceCalendar() {
  const start = month(0, attDate);
  const length = asDate(shift(-1, month(1, start))).getDate();
  const offset = (asDate(start).getDay() + 6) % 7;
  const title = asDate(start).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const attended = new Set(visits(SELF).map((visit) => visit.date));
  const m = selfMember();
  const labels = {
    present: 'Attended',
    absent: 'No visit',
    waiting: 'Today, no visit yet',
    neutral: 'Outside attendance period',
  };
  let markup = '<span aria-hidden="true"></span>'.repeat(offset);
  let present = 0,
    absent = 0;
  for (let day = 1; day <= length; day++) {
    const date = shift(day - 1, start);
    const state = calendarStatus(date, attended.has(date), m);
    if (state === 'present') present++;
    if (state === 'absent') absent++;
    const symbol = state === 'present' ? '✓' : state === 'absent' ? '−' : '';
    markup += `<button type="button" class="calDay ${state}" data-date="${date}" aria-label="${displayDate(date)}, ${labels[state]}"
      ${date === today ? 'aria-current="date"' : ''} ${state === 'neutral' ? 'disabled' : act('calendarDay:' + date)}>
      <span>${day}</span><b aria-hidden="true">${symbol}</b></button>`;
  }
  const arrow = (dir, iconName, label, disabled) =>
    btn(
      '',
      'calendarMonth:' + dir,
      iconName,
      'iconbtn',
      'aria-label="' + label + '" title="' + label + '"' + (disabled ? ' disabled' : ''),
    );
  const controls = group(
    (start !== month(0) ? link('Today', 'calendarMonth:0') : '') +
      arrow(-1, 'ChevronLeft', 'Previous month', start <= month(0, m.joined)) +
      arrow(1, 'ChevronRight', 'Next month', start >= month(0)),
  );
  return section(
    title,
    `<div class="calendarBody">
      <div class="calendarGrid">
        ${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => '<span class="calHeading">' + day + '</span>').join('')}
        ${markup}
      </div>
      <div class="calLegend">
        <span><i class="present">✓</i>Attended <b>${present}</b></span>
        <span><i class="absent">−</i>No visit <b>${absent}</b></span>
        <span><i class="neutral"></i>Unmarked</span>
      </div>
    </div>`,
    controls,
    'memberCalendar',
  );
}
function calendarMonth(step) {
  if (role !== 'member') return;
  const date = +step === 0 ? today : month(+step, attDate);
  if (date > today || date < month(0, selfMember().joined)) return;
  attRange = 'Monthly';
  attDate = date.slice(0, 7) === today.slice(0, 7) ? today : date;
  pageNum = 0;
  renderPage();
}
function calendarDay(date) {
  if (role !== 'member') return;
  const list = visits(SELF).filter((visit) => visit.date === date);
  const body = list
    .map((v) => row('Check-in · ' + timeLabel(v.start), v.end ? 'Out · ' + timeLabel(v.end) : 'No check-out'))
    .join('');
  modal(
    displayDate(date),
    body || note(date === today ? 'No check-in yet today.' : 'No visit recorded on this day.'),
  );
}
const attendanceActions = {
  gymQR: gymPoster,
  rotateGymQR: replaceGymCode,
  scanGym,
  myCheckout,
  calendarMonth,
  calendarDay,
  printGymQR() {
    if (can('Attendance') && $('#posterCode')) window.print();
  },
  saveGymQR() {
    const svg = $('#posterCode svg');
    if (can('Attendance') && svg)
      download('Gym-check-in.svg', new Blob([svg.outerHTML], { type: 'image/svg+xml' }));
  },
};
