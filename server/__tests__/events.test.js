// Events: leads of the matching type create, admin approves, students sign up
// first come first served up to a cap, managers mark attendance -> hours.
const sqlite3 = require('sqlite3');
const express = require('express');
const request = require('supertest');

let mockDb;
jest.mock('../database', () => ({ getDb: () => mockDb }));
const router = require('../routes/events');
const { generateToken, authenticateToken } = require('../middleware/auth');

const app = express();
app.use(express.json());
app.use('/api/events', authenticateToken, router);
const as = (user) => ({ Authorization: `Bearer ${generateToken(user)}` });
const ADMIN = as({ type: 'admin' });
const LEAD = as({ type: 'student', studentId: 'L1' });        // concessions lead
const SPIRIT = as({ type: 'student', studentId: 'L2' });      // spirit week lead
const ANA = as({ type: 'student', studentId: 'S1' });
const BEN = as({ type: 'student', studentId: 'S2' });
const exec = (sql) => new Promise((res, rej) => mockDb.exec(sql, (e) => (e ? rej(e) : res())));
const one = (sql, p = []) => new Promise((res, rej) => mockDb.get(sql, p, (e, r) => (e ? rej(e) : res(r))));
const day = (offset) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date(Date.now() + offset * 864e5));

beforeEach(async () => {
  mockDb = new sqlite3.Database(':memory:');
  await exec(`
    CREATE TABLE students (id INTEGER PRIMARY KEY, student_id TEXT UNIQUE, name TEXT, is_lead INTEGER DEFAULT 0, lead_type TEXT, is_former INTEGER DEFAULT 0);
    INSERT INTO students (student_id, name, is_lead, lead_type) VALUES ('L1', 'Lead', 1, 'concessions'), ('L2', 'Spirit', 1, 'spirit_week'),
      ('S1', 'Ana', 0, NULL), ('S2', 'Ben', 0, NULL);
    CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT, start_date TEXT NOT NULL, end_date TEXT NOT NULL,
      default_time_in TEXT NOT NULL, default_time_out TEXT NOT NULL, check_in_code TEXT, status TEXT DEFAULT 'pending', created_by TEXT NOT NULL,
      approved_by TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, approved_at DATETIME, completed_at DATETIME, event_type TEXT DEFAULT 'concessions');
    CREATE TABLE event_shifts (id INTEGER PRIMARY KEY AUTOINCREMENT, event_id INTEGER NOT NULL, shift_date DATE NOT NULL, time_in TEXT NOT NULL,
      time_out TEXT NOT NULL, capacity INTEGER NOT NULL DEFAULT 1, label TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE shift_signups (id INTEGER PRIMARY KEY AUTOINCREMENT, shift_id INTEGER NOT NULL, student_id TEXT NOT NULL,
      signed_up_at DATETIME DEFAULT CURRENT_TIMESTAMP, attended INTEGER, hours_id INTEGER, confirmed_by TEXT, confirmed_at DATETIME, UNIQUE(shift_id, student_id));
    CREATE TABLE hours (id INTEGER PRIMARY KEY AUTOINCREMENT, student_id TEXT, date TEXT, time_in TEXT, time_out TEXT, item TEXT, hour_type TEXT);
  `);
});
afterEach(() => new Promise((r) => mockDb.close(r)));

const createConcessions = (headers, date = day(2), capacity = 1) => request(app).post('/api/events').set(headers)
  .send({ name: 'Football', eventType: 'concessions', shifts: [{ date, timeIn: '16:00', timeOut: '19:00', capacity }] });

test('only a lead of the matching type (or admin) can create; a lead\'s event waits for approval', async () => {
  expect((await createConcessions(ANA)).status).toBe(403);
  expect((await createConcessions(SPIRIT)).status).toBe(403);
  const r = await createConcessions(LEAD);
  expect(r.status).toBe(200);
  expect(r.body.status).toBe('pending');
  expect((await createConcessions(ADMIN)).body.status).toBe('approved');

  // Students don't see the pending one and can't sign up for it
  const list = (await request(app).get('/api/events').set(ANA)).body.events;
  expect(list.map((e) => e.status)).toEqual(['approved']);
  const pendingShift = (await one('SELECT id FROM event_shifts WHERE event_id = ?', [r.body.id])).id;
  expect((await request(app).post(`/api/events/shifts/${pendingShift}/signup`).set(ANA)).status).toBe(404);
  expect((await request(app).post(`/api/events/${r.body.id}/approve`).set(LEAD)).status).toBe(403);
  expect((await request(app).post(`/api/events/${r.body.id}/approve`).set(ADMIN)).status).toBe(200);
  expect((await request(app).post(`/api/events/shifts/${pendingShift}/signup`).set(ANA)).status).toBe(200);
});

test('first come first served: a full shift refuses until a manager raises the cap', async () => {
  const { id } = (await createConcessions(ADMIN)).body;
  const shift = (await one('SELECT id FROM event_shifts WHERE event_id = ?', [id])).id;
  expect((await request(app).post(`/api/events/shifts/${shift}/signup`).set(ANA)).status).toBe(200);
  expect((await request(app).post(`/api/events/shifts/${shift}/signup`).set(BEN)).status).toBe(409);
  expect((await request(app).put(`/api/events/shifts/${shift}`).set(ANA).send({ capacity: 2 })).status).toBe(403);
  expect((await request(app).put(`/api/events/shifts/${shift}`).set(LEAD).send({ capacity: 0 })).status).toBe(400);
  expect((await request(app).put(`/api/events/shifts/${shift}`).set(LEAD).send({ capacity: 2 })).status).toBe(200);
  expect((await request(app).post(`/api/events/shifts/${shift}/signup`).set(BEN)).status).toBe(200);
  // Students only see counts, managers see the roster
  const studentView = (await request(app).get('/api/events').set(BEN)).body.events[0].shifts[0];
  expect(studentView.roster).toBeUndefined();
  expect(studentView.mine).toEqual({ attended: null });
  expect((await request(app).get('/api/events').set(LEAD)).body.events[0].shifts[0].roster).toHaveLength(2);
});

test('attendance logs hours with the event type; unmarking removes them; spirit week lead cannot mark concessions', async () => {
  const { id } = (await createConcessions(ADMIN, day(0), 3)).body;
  const shift = (await one('SELECT id FROM event_shifts WHERE event_id = ?', [id])).id;
  await request(app).post(`/api/events/shifts/${shift}/signup`).set(ANA);
  expect((await request(app).post(`/api/events/shifts/${shift}/attendance`).set(SPIRIT).send({ studentId: 'S1', attended: true })).status).toBe(403);
  expect((await request(app).post(`/api/events/shifts/${shift}/attendance`).set(LEAD).send({ studentId: 'S1', attended: true })).status).toBe(200);
  const h = await one("SELECT * FROM hours WHERE student_id = 'S1'");
  expect(h).toMatchObject({ date: day(0), time_in: '16:00', time_out: '19:00', hour_type: 'concessions', item: 'Concessions: Football' });
  // Marking twice doesn't double-log; a walk-in can be added
  await request(app).post(`/api/events/shifts/${shift}/attendance`).set(LEAD).send({ studentId: 'S1', attended: true });
  await request(app).post(`/api/events/shifts/${shift}/attendance`).set(LEAD).send({ studentId: 'S2', attended: true });
  expect((await one('SELECT COUNT(*) n FROM hours')).n).toBe(2);
  // Can't cancel an event with logged hours; unmark removes the hours
  expect((await request(app).post(`/api/events/${id}/cancel`).set(LEAD)).status).toBe(400);
  await request(app).post(`/api/events/shifts/${shift}/attendance`).set(LEAD).send({ studentId: 'S1', attended: false });
  expect((await one("SELECT COUNT(*) n FROM hours WHERE student_id = 'S1'")).n).toBe(0);
});

test("a hand-logged identical entry is reused, not doubled, and not deleted on unmark", async () => {
  const { id } = (await createConcessions(ADMIN, day(0), 2)).body;
  const shift = (await one('SELECT id FROM event_shifts WHERE event_id = ?', [id])).id;
  await exec(`INSERT INTO hours (student_id, date, time_in, time_out, item) VALUES ('S1', '${day(0)}', '16:00', '19:00', 'my own')`);
  await request(app).post(`/api/events/shifts/${shift}/attendance`).set(LEAD).send({ studentId: 'S1', attended: true });
  expect((await one("SELECT COUNT(*) n FROM hours WHERE student_id = 'S1'")).n).toBe(1);
  await request(app).post(`/api/events/shifts/${shift}/attendance`).set(LEAD).send({ studentId: 'S1', attended: false });
  expect((await one("SELECT COUNT(*) n FROM hours WHERE student_id = 'S1'")).n).toBe(1);
});

test('timing rules: no attendance before the day, no sign-up after it, drop only before the day', async () => {
  const future = (await createConcessions(ADMIN, day(3), 2)).body.id;
  const fShift = (await one('SELECT id FROM event_shifts WHERE event_id = ?', [future])).id;
  await request(app).post(`/api/events/shifts/${fShift}/signup`).set(ANA);
  expect((await request(app).post(`/api/events/shifts/${fShift}/attendance`).set(LEAD).send({ studentId: 'S1', attended: true })).status).toBe(400);
  expect((await request(app).delete(`/api/events/shifts/${fShift}/signup`).set(ANA)).status).toBe(200);
  const past = (await createConcessions(ADMIN, day(-2), 2)).body.id;
  const pShift = (await one('SELECT id FROM event_shifts WHERE event_id = ?', [past])).id;
  expect((await request(app).post(`/api/events/shifts/${pShift}/signup`).set(ANA)).status).toBe(400);
});
