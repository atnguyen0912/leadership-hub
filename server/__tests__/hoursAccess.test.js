// Students sign in with only their student ID, so they may only see and change
// their own hours; student records and everyone's hours are admin-only.
const request = require('supertest');
const { createTestDb, initTestSchema, closeTestDb, getTestDb } = require('./setup');
const { generateToken } = require('../middleware/auth');

let app;
const student = (id) => `Bearer ${generateToken({ type: 'student', studentId: id, name: 'S' })}`;
const admin = `Bearer ${generateToken({ type: 'admin' })}`;
const exec = (sql) => new Promise((res, rej) => getTestDb().exec(sql, (e) => (e ? rej(e) : res())));
const one = (sql) => new Promise((res, rej) => getTestDb().get(sql, [], (e, r) => (e ? rej(e) : res(r))));

beforeAll(async () => {
  await createTestDb();
  await initTestSchema();
  await exec(`
    ALTER TABLE students ADD COLUMN is_former INTEGER DEFAULT 0;
    DROP TABLE hours;
    CREATE TABLE hours (id INTEGER PRIMARY KEY AUTOINCREMENT, student_id TEXT NOT NULL, date TEXT NOT NULL, time_in TEXT, time_out TEXT,
      item TEXT, hour_type TEXT DEFAULT 'other', created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO students (student_id, name) VALUES ('111', 'Ana'), ('222', 'Ben');
    INSERT INTO hours (id, student_id, date, time_in, time_out, item) VALUES (1, '111', '2026-12-01', '15:00', '16:00', 'a'),
                                                                     (2, '222', '2026-12-01', '15:00', '17:00', 'b');
  `);
  app = require('../app');
});
afterAll(async () => { await closeTestDb(); });

test('a student reads and logs their own hours', async () => {
  expect((await request(app).get('/api/hours/student/111').set('Authorization', student('111'))).status).toBe(200);
  expect((await request(app).get('/api/hours/stats/111').set('Authorization', student('111'))).status).toBe(200);
  const r = await request(app).post('/api/hours').set('Authorization', student('111'))
    .send({ studentId: '111', date: '2026-12-02', timeIn: '15:00', timeOut: '16:00' });
  expect(r.status).toBe(200);
});

test("a student can't read, log, edit or delete someone else's hours", async () => {
  expect((await request(app).get('/api/hours/student/222').set('Authorization', student('111'))).status).toBe(403);
  expect((await request(app).get('/api/hours/stats/222').set('Authorization', student('111'))).status).toBe(403);
  expect((await request(app).post('/api/hours').set('Authorization', student('111'))
    .send({ studentId: '222', date: '2026-12-03', timeIn: '15:00', timeOut: '16:00' })).status).toBe(403);
  expect((await request(app).put('/api/hours/2').set('Authorization', student('111'))
    .send({ date: '2026-12-01', timeIn: '15:00', timeOut: '20:00' })).status).toBe(403);
  expect((await request(app).delete('/api/hours/2').set('Authorization', student('111'))).status).toBe(403);
  expect((await one('SELECT time_out FROM hours WHERE id = 2')).time_out).toBe('17:00');
});

test('everyone-hours and student management are admin-only', async () => {
  for (const [method, url] of [['get', '/api/hours/all'], ['get', '/api/hours/stats'], ['get', '/api/students'], ['delete', '/api/students/222']]) {
    expect((await request(app)[method](url).set('Authorization', student('111'))).status).toBe(403);
  }
  expect((await one("SELECT COUNT(*) n FROM students WHERE student_id = '222'")).n).toBe(1);
  expect((await request(app).get('/api/hours/all').set('Authorization', admin)).status).toBe(200);
});

test('a student can delete their own entry; an admin can delete anyone\'s', async () => {
  expect((await request(app).delete('/api/hours/1').set('Authorization', student('111'))).status).toBe(200);
  expect((await request(app).delete('/api/hours/2').set('Authorization', admin)).status).toBe(200);
});
