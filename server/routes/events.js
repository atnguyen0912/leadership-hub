/**
 * Events: Spirit Week and Concessions.
 *
 *  - A lead whose lead type matches the event type (or an admin) creates an
 *    event with one or more shifts. Leads' events wait for admin approval;
 *    an admin's are approved right away.
 *  - Students sign up for shifts, first come first served, up to each shift's
 *    cap. A full shift stays closed until a manager raises the cap.
 *  - After a shift, a manager marks who showed up. Marking a student present
 *    logs their hours (hour type = event type); unmarking removes them.
 *
 * Who is who comes from the sign-in token and the students table, never from
 * the request body: students sign in with only their ID.
 */
const express = require('express');
const { run, get, all, transaction } = require('../db-utils');
const schoolYear = require('../utils/schoolYear');

const router = express.Router();

const EVENT_TYPES = {
  spirit_week: 'Spirit Week',
  concessions: 'Concessions'
};
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TZ = process.env.APP_TIMEZONE || 'America/Los_Angeles';

// Today's date where the school is (the server runs in UTC)
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());

const isAdmin = (req) => req.user && req.user.type === 'admin';

// The signed-in student's current lead type, read fresh from the database
async function leadTypeOf(req) {
  if (!req.user || req.user.type !== 'student') return null;
  const s = await get('SELECT is_lead, lead_type, COALESCE(is_former, 0) as is_former FROM students WHERE student_id = ?', [req.user.studentId]);
  return s && s.is_lead && !s.is_former ? s.lead_type : null;
}

async function canManageType(req, eventType) {
  return isAdmin(req) || (await leadTypeOf(req)) === eventType;
}

function cleanShift(raw) {
  const shift = {
    date: String(raw.date || ''),
    timeIn: String(raw.timeIn || ''),
    timeOut: String(raw.timeOut || ''),
    capacity: parseInt(raw.capacity, 10),
    label: raw.label ? String(raw.label).trim().slice(0, 60) : null
  };
  if (!DATE.test(shift.date)) return { error: 'Each shift needs a date' };
  if (!TIME.test(shift.timeIn) || !TIME.test(shift.timeOut)) return { error: 'Each shift needs a start and end time' };
  if (shift.timeOut <= shift.timeIn) return { error: 'A shift has to end after it starts' };
  if (!(shift.capacity >= 1 && shift.capacity <= 200)) return { error: 'Each shift needs a cap of at least 1 student' };
  return { shift };
}

async function loadShift(shiftId) {
  return get(
    `SELECT sh.*, e.event_type, e.status, e.name as event_name,
            (SELECT COUNT(*) FROM shift_signups su WHERE su.shift_id = sh.id) as taken
     FROM event_shifts sh JOIN events e ON e.id = sh.event_id WHERE sh.id = ?`,
    [shiftId]
  );
}

const wrap = (fn) => (req, res) => fn(req, res).catch((err) => {
  if (!err.status) console.error('Events error:', err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Database error' });
});
const fail = (status, message) => Object.assign(new Error(message), { status });

// GET /api/events - events this person can see, with shifts.
// Students: approved events (plus any they signed up for). Managers and admins
// also get pending events of their type and each shift's roster.
router.get('/', wrap(async (req, res) => {
  const admin = isAdmin(req);
  const leadType = await leadTypeOf(req);
  const me = req.user.studentId || null;
  const since = schoolYear.rangeForLabel(schoolYear.currentLabel()).startDate;

  const events = await all(
    `SELECT e.id, e.name, e.description, e.event_type, e.status, e.created_by, e.start_date, e.end_date,
            e.approved_by, e.approved_at, s.name as created_by_name
     FROM events e LEFT JOIN students s ON s.student_id = e.created_by
     WHERE e.end_date >= ? ORDER BY e.start_date, e.id`,
    [since]
  );
  const shifts = await all(
    `SELECT sh.* FROM event_shifts sh JOIN events e ON e.id = sh.event_id
     WHERE e.end_date >= ? ORDER BY sh.shift_date, sh.time_in`,
    [since]
  );
  const signups = await all(
    `SELECT su.shift_id, su.student_id, su.attended, su.signed_up_at, st.name
     FROM shift_signups su JOIN event_shifts sh ON sh.id = su.shift_id
     LEFT JOIN students st ON st.student_id = su.student_id
     ORDER BY su.signed_up_at`
  );

  const result = [];
  for (const e of events) {
    const canManage = admin || leadType === e.event_type;
    const mine = signups.some((x) => x.student_id === me && shifts.some((sh) => sh.id === x.shift_id && sh.event_id === e.id));
    if (!canManage && e.status !== 'approved' && !mine) continue;
    if (!canManage && e.status === 'cancelled' && !mine) continue;
    result.push({
      id: e.id,
      name: e.name,
      description: e.description,
      eventType: e.event_type,
      typeLabel: EVENT_TYPES[e.event_type] || e.event_type,
      status: e.status,
      createdBy: e.created_by,
      createdByName: e.created_by === 'admin' ? 'Admin' : e.created_by_name,
      startDate: e.start_date,
      endDate: e.end_date,
      canManage,
      shifts: shifts.filter((sh) => sh.event_id === e.id).map((sh) => {
        const list = signups.filter((x) => x.shift_id === sh.id);
        const mySignup = list.find((x) => x.student_id === me);
        return {
          id: sh.id,
          date: sh.shift_date,
          timeIn: sh.time_in,
          timeOut: sh.time_out,
          label: sh.label,
          capacity: sh.capacity,
          taken: list.length,
          full: list.length >= sh.capacity,
          mine: mySignup ? { attended: mySignup.attended } : null,
          roster: canManage ? list.map((x) => ({ studentId: x.student_id, name: x.name, attended: x.attended })) : undefined
        };
      })
    });
  }
  res.json({ today: today(), isAdmin: admin, leadType, events: result });
}));

// GET /api/events/students - names for marking walk-ins (managers and admins only)
router.get('/students', wrap(async (req, res) => {
  if (!isAdmin(req) && !(await leadTypeOf(req))) throw fail(403, 'Only event managers can see the student list');
  res.json(await all('SELECT student_id as studentId, name FROM students WHERE COALESCE(is_former, 0) = 0 ORDER BY name'));
}));

// POST /api/events - create an event with its shifts
router.post('/', wrap(async (req, res) => {
  const { name, description, eventType } = req.body;
  if (!EVENT_TYPES[eventType]) throw fail(400, 'Pick Spirit Week or Concessions');
  if (!name || !String(name).trim()) throw fail(400, 'Give the event a name');
  if (!(await canManageType(req, eventType))) throw fail(403, `Only ${EVENT_TYPES[eventType]} leads can create ${EVENT_TYPES[eventType]} events`);
  const shifts = [];
  for (const raw of req.body.shifts || []) {
    const { shift, error } = cleanShift(raw);
    if (error) throw fail(400, error);
    shifts.push(shift);
  }
  if (shifts.length === 0) throw fail(400, 'Add at least one shift');
  const dates = shifts.map((s) => s.date).sort();
  const admin = isAdmin(req);
  let id;
  await transaction(async ({ run: txRun }) => {
    const r = await txRun(
      `INSERT INTO events (name, description, event_type, start_date, end_date, default_time_in, default_time_out,
                           created_by, status, approved_by, approved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${admin ? 'CURRENT_TIMESTAMP' : 'NULL'})`,
      [String(name).trim(), description || '', eventType, dates[0], dates[dates.length - 1], shifts[0].timeIn, shifts[0].timeOut,
        admin ? 'admin' : req.user.studentId, admin ? 'approved' : 'pending', admin ? 'admin' : null]
    );
    id = r.lastID;
    for (const s of shifts) {
      await txRun('INSERT INTO event_shifts (event_id, shift_date, time_in, time_out, capacity, label) VALUES (?, ?, ?, ?, ?, ?)',
        [id, s.date, s.timeIn, s.timeOut, s.capacity, s.label]);
    }
  });
  res.json({ success: true, id, status: admin ? 'approved' : 'pending' });
}));

async function loadEvent(req, id, { manage = false } = {}) {
  const event = await get('SELECT * FROM events WHERE id = ?', [id]);
  if (!event) throw fail(404, 'Event not found');
  if (manage && !(await canManageType(req, event.event_type))) throw fail(403, 'Only managers of this kind of event can change it');
  return event;
}

async function refreshDates(eventId, txRun = run) {
  await txRun(
    `UPDATE events SET start_date = COALESCE((SELECT MIN(shift_date) FROM event_shifts WHERE event_id = ?), start_date),
                       end_date = COALESCE((SELECT MAX(shift_date) FROM event_shifts WHERE event_id = ?), end_date)
     WHERE id = ?`,
    [eventId, eventId, eventId]
  );
}

// PUT /api/events/:id - rename or re-describe
router.put('/:id', wrap(async (req, res) => {
  await loadEvent(req, req.params.id, { manage: true });
  const { name, description } = req.body;
  if (name !== undefined && !String(name).trim()) throw fail(400, 'Give the event a name');
  await run('UPDATE events SET name = COALESCE(?, name), description = COALESCE(?, description) WHERE id = ?',
    [name !== undefined ? String(name).trim() : null, description !== undefined ? description : null, req.params.id]);
  res.json({ success: true });
}));

// POST /api/events/:id/approve | /reject - admin only
router.post('/:id/approve', wrap(async (req, res) => {
  if (!isAdmin(req)) throw fail(403, 'Admin access required');
  const event = await loadEvent(req, req.params.id);
  if (event.status !== 'pending') throw fail(400, 'Only pending events can be approved');
  await run("UPDATE events SET status = 'approved', approved_by = 'admin', approved_at = CURRENT_TIMESTAMP WHERE id = ?", [event.id]);
  res.json({ success: true });
}));

router.post('/:id/reject', wrap(async (req, res) => {
  if (!isAdmin(req)) throw fail(403, 'Admin access required');
  const event = await loadEvent(req, req.params.id);
  if (event.status !== 'pending') throw fail(400, 'Only pending events can be rejected');
  await run("UPDATE events SET status = 'cancelled' WHERE id = ?", [event.id]);
  res.json({ success: true });
}));

// POST /api/events/:id/cancel - managers; refused once anyone's hours are logged
router.post('/:id/cancel', wrap(async (req, res) => {
  const event = await loadEvent(req, req.params.id, { manage: true });
  const logged = await get(
    'SELECT COUNT(*) as n FROM shift_signups su JOIN event_shifts sh ON sh.id = su.shift_id WHERE sh.event_id = ? AND su.attended = 1',
    [event.id]
  );
  if (logged.n > 0) throw fail(400, 'Hours were already logged for this event. Unmark attendance first.');
  await run("UPDATE events SET status = 'cancelled' WHERE id = ?", [event.id]);
  res.json({ success: true });
}));

// POST /api/events/:id/shifts - add a shift
router.post('/:id/shifts', wrap(async (req, res) => {
  const event = await loadEvent(req, req.params.id, { manage: true });
  if (event.status === 'cancelled') throw fail(400, 'This event was cancelled');
  const { shift, error } = cleanShift(req.body);
  if (error) throw fail(400, error);
  const r = await run('INSERT INTO event_shifts (event_id, shift_date, time_in, time_out, capacity, label) VALUES (?, ?, ?, ?, ?, ?)',
    [event.id, shift.date, shift.timeIn, shift.timeOut, shift.capacity, shift.label]);
  await refreshDates(event.id);
  res.json({ success: true, id: r.lastID });
}));

// PUT /api/events/shifts/:shiftId - change the cap (or times while nobody's hours are logged)
router.put('/shifts/:shiftId', wrap(async (req, res) => {
  const sh = await loadShift(req.params.shiftId);
  if (!sh) throw fail(404, 'Shift not found');
  if (!(await canManageType(req, sh.event_type))) throw fail(403, 'Only managers of this kind of event can change it');
  const next = cleanShift({
    date: req.body.date ?? sh.shift_date,
    timeIn: req.body.timeIn ?? sh.time_in,
    timeOut: req.body.timeOut ?? sh.time_out,
    capacity: req.body.capacity ?? sh.capacity,
    label: req.body.label ?? sh.label
  });
  if (next.error) throw fail(400, next.error);
  const s = next.shift;
  if (s.capacity < sh.taken) throw fail(400, `${sh.taken} students already signed up; the cap can't go below that`);
  const timesChanged = s.date !== sh.shift_date || s.timeIn !== sh.time_in || s.timeOut !== sh.time_out;
  if (timesChanged) {
    const logged = await get('SELECT COUNT(*) as n FROM shift_signups WHERE shift_id = ? AND attended = 1', [sh.id]);
    if (logged.n > 0) throw fail(400, "Hours are already logged for this shift, so its date and times can't change");
  }
  await run('UPDATE event_shifts SET shift_date = ?, time_in = ?, time_out = ?, capacity = ?, label = ? WHERE id = ?',
    [s.date, s.timeIn, s.timeOut, s.capacity, s.label, sh.id]);
  await refreshDates(sh.event_id);
  res.json({ success: true });
}));

// DELETE /api/events/shifts/:shiftId - only while nobody is signed up
router.delete('/shifts/:shiftId', wrap(async (req, res) => {
  const sh = await loadShift(req.params.shiftId);
  if (!sh) throw fail(404, 'Shift not found');
  if (!(await canManageType(req, sh.event_type))) throw fail(403, 'Only managers of this kind of event can change it');
  if (sh.taken > 0) throw fail(400, 'Students are signed up for this shift');
  const left = await get('SELECT COUNT(*) as n FROM event_shifts WHERE event_id = ?', [sh.event_id]);
  if (left.n <= 1) throw fail(400, "An event needs at least one shift; cancel the event instead");
  await run('DELETE FROM event_shifts WHERE id = ?', [sh.id]);
  await refreshDates(sh.event_id);
  res.json({ success: true });
}));

// POST /api/events/shifts/:shiftId/signup - a student signs up (first come, first served)
router.post('/shifts/:shiftId/signup', wrap(async (req, res) => {
  if (req.user.type !== 'student') throw fail(403, 'Only students sign up for shifts');
  const sh = await loadShift(req.params.shiftId);
  if (!sh || sh.status !== 'approved') throw fail(404, 'This shift is not open for sign-up');
  if (sh.shift_date < today()) throw fail(400, 'This shift already happened');
  const studentId = req.user.studentId;
  const existing = await get('SELECT id FROM shift_signups WHERE shift_id = ? AND student_id = ?', [sh.id, studentId]);
  if (existing) throw fail(400, "You're already signed up for this shift");
  // One statement, so two students can't take the last spot at once
  const r = await run(
    `INSERT INTO shift_signups (shift_id, student_id)
     SELECT ?, ? WHERE (SELECT COUNT(*) FROM shift_signups WHERE shift_id = ?) < (SELECT capacity FROM event_shifts WHERE id = ?)`,
    [sh.id, studentId, sh.id, sh.id]
  );
  if (r.changes === 0) throw fail(409, 'This shift is full. Ask a manager to add more spots.');
  res.json({ success: true });
}));

// DELETE /api/events/shifts/:shiftId/signup - a student drops a shift before its day
router.delete('/shifts/:shiftId/signup', wrap(async (req, res) => {
  if (req.user.type !== 'student') throw fail(403, 'Only students sign up for shifts');
  const sh = await loadShift(req.params.shiftId);
  if (!sh) throw fail(404, 'Shift not found');
  const mine = await get('SELECT * FROM shift_signups WHERE shift_id = ? AND student_id = ?', [sh.id, req.user.studentId]);
  if (!mine) throw fail(404, "You're not signed up for this shift");
  if (mine.attended === 1) throw fail(400, 'Your hours for this shift are already logged');
  if (sh.shift_date <= today()) throw fail(400, "It's the day of the shift; ask a manager to take you off");
  await run('DELETE FROM shift_signups WHERE id = ?', [mine.id]);
  res.json({ success: true });
}));

// POST /api/events/shifts/:shiftId/attendance - manager marks a student present or not.
// Present logs the shift's hours; not present removes hours this logged.
// A student who wasn't signed up (a walk-in) can be marked present too.
router.post('/shifts/:shiftId/attendance', wrap(async (req, res) => {
  const sh = await loadShift(req.params.shiftId);
  if (!sh) throw fail(404, 'Shift not found');
  if (!(await canManageType(req, sh.event_type))) throw fail(403, 'Only managers of this kind of event can take attendance');
  if (sh.status !== 'approved') throw fail(400, 'This event is not approved');
  if (sh.shift_date > today()) throw fail(400, "You can take attendance on or after the shift's day");
  const studentId = String(req.body.studentId || '');
  const present = req.body.attended === true;
  const student = await get('SELECT student_id, name FROM students WHERE student_id = ?', [studentId]);
  if (!student) throw fail(404, 'Student not found');
  const by = isAdmin(req) ? 'admin' : req.user.studentId;

  await transaction(async ({ run: txRun, get: txGet }) => {
    let signup = await txGet('SELECT * FROM shift_signups WHERE shift_id = ? AND student_id = ?', [sh.id, studentId]);
    if (!signup) {
      if (!present) return;
      await txRun('INSERT INTO shift_signups (shift_id, student_id) VALUES (?, ?)', [sh.id, studentId]);
      signup = await txGet('SELECT * FROM shift_signups WHERE shift_id = ? AND student_id = ?', [sh.id, studentId]);
    }
    if (present && signup.attended !== 1) {
      // Reuse an identical entry the student already logged by hand, so hours aren't counted twice
      const same = await txGet('SELECT id FROM hours WHERE student_id = ? AND date = ? AND time_in = ? AND time_out = ?',
        [studentId, sh.shift_date, sh.time_in, sh.time_out]);
      // hours_id is only kept for entries this created, so unmarking never deletes a hand-logged one
      let hoursId = null;
      if (!same) {
        const label = `${EVENT_TYPES[sh.event_type]}: ${sh.event_name}${sh.label ? ` (${sh.label})` : ''}`;
        const r = await txRun('INSERT INTO hours (student_id, date, time_in, time_out, item, hour_type) VALUES (?, ?, ?, ?, ?, ?)',
          [studentId, sh.shift_date, sh.time_in, sh.time_out, label, sh.event_type]);
        hoursId = r.lastID;
      }
      await txRun('UPDATE shift_signups SET attended = 1, hours_id = ?, confirmed_by = ?, confirmed_at = CURRENT_TIMESTAMP WHERE id = ?',
        [hoursId, by, signup.id]);
    } else if (!present) {
      if (signup.attended === 1 && signup.hours_id) await txRun('DELETE FROM hours WHERE id = ?', [signup.hours_id]);
      await txRun('UPDATE shift_signups SET attended = 0, hours_id = NULL, confirmed_by = ?, confirmed_at = CURRENT_TIMESTAMP WHERE id = ?',
        [by, signup.id]);
    }
  });
  res.json({ success: true });
}));

module.exports = router;
module.exports.EVENT_TYPES = EVENT_TYPES;
