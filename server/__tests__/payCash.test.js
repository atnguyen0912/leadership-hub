// Deposits and paying the purchaser, on the cash-on-hand model:
// cash on hand = last session's closing count - deposits and payments since.
const sqlite3 = require('sqlite3');
const express = require('express');
const request = require('supertest');

let mockDb;
jest.mock('../database', () => ({ getDb: () => mockDb }));
jest.mock('../db-utils', () => {
  const wrap = (fn) => (sql, p = []) => new Promise((res, rej) => mockDb[fn](sql, p, function (e, r) { if (e) rej(e); else res(fn === 'run' ? this : r); }));
  const run = wrap('run'); const get = wrap('get'); const all = wrap('all');
  return { run, get, all, transaction: async (cb) => { await run('BEGIN'); try { const r = await cb({ run, get, all }); await run('COMMIT'); return r; } catch (e) { await run('ROLLBACK'); throw e; } } };
});
jest.mock('../middleware/auth', () => ({ requirePermission: () => (req, res, next) => next(), requireAdmin: (req, res, next) => next() }));

const router = require('../routes/cashbox');
const app = express();
app.use(express.json());
app.use('/api/cashbox', router);
const exec = (sql) => new Promise((res, rej) => mockDb.exec(sql, (e) => (e ? rej(e) : res())));
const api = request(app);

// The data below is dated in school year 2026-27; pin the clock (dates only) so it stays there
beforeAll(() => jest.useFakeTimers({
  now: new Date('2026-12-17T20:00:00Z'),
  doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'hrtime', 'performance']
}));
afterAll(() => jest.useRealTimers());

beforeEach(async () => {
  mockDb = new sqlite3.Database(':memory:');
  await exec(`
    CREATE TABLE cashbox_programs (id INTEGER PRIMARY KEY, name TEXT, balance REAL DEFAULT 0, active INTEGER DEFAULT 1);
    INSERT INTO cashbox_programs (id, name, balance) VALUES (1, 'Football', 300), (2, 'Track', 0);
    CREATE TABLE concession_sessions (id INTEGER PRIMARY KEY, name TEXT, program_id INTEGER, status TEXT, is_test INTEGER DEFAULT 0,
      profit REAL, end_total REAL, closed_at DATETIME, created_at DATETIME, bulk_cogs REAL DEFAULT 0);
    -- Game 2 was held last but closed first: cash on hand must come from Game 2
    INSERT INTO concession_sessions (id, name, program_id, status, is_test, profit, end_total, closed_at, created_at) VALUES (1, 'Game 1', 1, 'closed', 0, 100, 400, '2026-12-09 20:00:00', '2026-12-01 17:00:00'),
                                           (2, 'Game 2', 1, 'closed', 0, 200, 700, '2026-12-08 20:00:00', '2026-12-08 17:00:00'),
    -- last school year: not part of this year's deposits
                                           (3, 'Old game', 1, 'closed', 0, 999, 50, '2026-05-01 20:00:00', '2026-05-01 17:00:00');
    CREATE TABLE program_transactions (id INTEGER PRIMARY KEY AUTOINCREMENT, program_id INTEGER, transaction_type TEXT, amount REAL,
      session_id INTEGER, reference_id INTEGER, description TEXT, created_by TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE losses (id INTEGER PRIMARY KEY, amount REAL, settled_to TEXT, settled_at DATETIME, created_at DATETIME);
    CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY, session_id INTEGER, subtotal REAL, final_total REAL, cogs_total REAL);
    CREATE TABLE deposits (id INTEGER PRIMARY KEY AUTOINCREMENT, deposit_date DATE NOT NULL, total REAL NOT NULL, notes TEXT,
      created_by TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE deposit_items (id INTEGER PRIMARY KEY AUTOINCREMENT, deposit_id INTEGER NOT NULL, program_id INTEGER NOT NULL, amount REAL NOT NULL);
    CREATE TABLE reimbursement_ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, entry_type TEXT, amount REAL, session_id INTEGER,
      reference_id INTEGER, notes TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO reimbursement_ledger (entry_type, amount) VALUES ('cogs_owed', 150), ('bulk_owed', 10), ('cashapp_received', 30);
  `);
});
afterEach(() => new Promise((r) => mockDb.close(r)));

test('deposit summary: cash from the last close, profit waiting per program, float and purchaser', async () => {
  const r = await api.get('/api/cashbox/deposits/summary');
  expect(r.body.cashOnHand).toBe(700);
  expect(r.body.toDeposit).toBe(300);
  expect(r.body.payPurchaser).toBe(130);
  expect(r.body.availableToDeposit).toBe(700 - 200 - 130);
  const football = r.body.programs.find((p) => p.name === 'Football');
  expect(football.undeposited).toBe(300);
  // The sessions behind it, this school year only (the May game is left out)
  expect(football.sessions.map((x) => x.name)).toEqual(['Game 1', 'Game 2']);
  expect(football.sessions.reduce((t, x) => t + x.profit, 0)).toBe(300);
});

test('a deposit lowers waiting profit and cash on hand, a past-dated one only the waiting profit, and undo restores it', async () => {
  const today = new Date().toISOString().slice(0, 10);
  const d = await api.post('/api/cashbox/deposits').send({ depositDate: today, items: [{ programId: 1, amount: 250 }], notes: 'slip 12' });
  expect(d.status).toBe(200);
  let s = (await api.get('/api/cashbox/deposits/summary')).body;
  expect(s.toDeposit).toBe(50);
  expect(s.cashOnHand).toBe(450);

  await api.post('/api/cashbox/deposits').send({ depositDate: '2026-11-15', items: [{ programId: 1, amount: 50 }] });
  s = (await api.get('/api/cashbox/deposits/summary')).body;
  expect(s.toDeposit).toBe(0);
  expect(s.cashOnHand).toBe(450);

  await api.delete(`/api/cashbox/deposits/${d.body.id}`);
  s = (await api.get('/api/cashbox/deposits/summary')).body;
  expect(s.toDeposit).toBe(250);
  expect(s.cashOnHand).toBe(700);
});

test('deposit checks: date required, no future date, asks before depositing more than waiting', async () => {
  expect((await api.post('/api/cashbox/deposits').send({ items: [{ programId: 1, amount: 10 }] })).status).toBe(400);
  expect((await api.post('/api/cashbox/deposits').send({ depositDate: '2999-01-01', items: [{ programId: 1, amount: 10 }] })).status).toBe(400);
  const over = await api.post('/api/cashbox/deposits').send({ depositDate: '2026-12-10', items: [{ programId: 2, amount: 10 }] });
  expect(over.status).toBe(400);
  expect(over.body.needsConfirm).toBe(true);
  expect((await api.post('/api/cashbox/deposits').send({ depositDate: '2026-12-10', items: [{ programId: 2, amount: 10 }], confirmed: true })).status).toBe(200);
});

test('paying the purchaser in cash comes off what is owed and off cash on hand', async () => {
  const r = await api.post('/api/cashbox/reimbursement/pay-cash').send({ amount: 130, notes: 'Paid purchaser' });
  expect(r.status).toBe(200);
  expect(r.body.summary.remaining).toBe(0);
  const s = (await api.get('/api/cashbox/deposits/summary')).body;
  expect(s.cashOnHand).toBe(570);
});

test('pay-cash needs a note and asks before overpaying', async () => {
  expect((await api.post('/api/cashbox/reimbursement/pay-cash').send({ amount: 10 })).status).toBe(400);
  const over = await api.post('/api/cashbox/reimbursement/pay-cash').send({ amount: 500, notes: 'x' });
  expect(over.status).toBe(400);
  expect(over.body.needsConfirm).toBe(true);
});
