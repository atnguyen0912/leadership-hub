// Paying the purchaser in cash records the payment and takes the bills out of the cashbox.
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
const one = (sql) => new Promise((res, rej) => mockDb.get(sql, [], (e, r) => (e ? rej(e) : res(r))));

beforeEach(async () => {
  mockDb = new sqlite3.Database(':memory:');
  await exec(`
    CREATE TABLE cashbox (id INTEGER PRIMARY KEY, quarters INTEGER DEFAULT 0, bills_1 INTEGER DEFAULT 0, bills_5 INTEGER DEFAULT 0,
      bills_10 INTEGER DEFAULT 0, bills_20 INTEGER DEFAULT 0, bills_50 INTEGER DEFAULT 0, bills_100 INTEGER DEFAULT 0, updated_at DATETIME);
    INSERT INTO cashbox (id, bills_20, bills_5) VALUES (1, 5, 4);
    CREATE TABLE cashbox_programs (id INTEGER PRIMARY KEY, name TEXT, balance REAL DEFAULT 0);
    INSERT INTO cashbox_programs VALUES (1, 'Football', 50);
    CREATE TABLE reimbursement_ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, entry_type TEXT, amount REAL, session_id INTEGER,
      reference_id INTEGER, notes TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO reimbursement_ledger (entry_type, amount) VALUES ('cogs_owed', 80), ('bulk_owed', 10), ('cashapp_received', 30);
  `);
});
afterEach(() => new Promise((r) => mockDb.close(r)));

test('summary follows the policy: owed goods + bulk, CashApp counts as paid', async () => {
  const r = await request(app).get('/api/cashbox/reimbursement');
  expect(r.body.grossOwed).toBe(90);
  expect(r.body.totalReceived).toBe(30);
  expect(r.body.remaining).toBe(60);
  expect(r.body.cashboxTotal).toBe(120);
  expect(r.body.extraCash).toBe(70);
  expect(r.body.suggestedPayment).toBe(60);
});

test('a cash payment comes out of the cashbox and off what is owed', async () => {
  const r = await request(app).post('/api/cashbox/reimbursement/pay-cash').send({ bills_20: 2, bills_5: 4, notes: 'Paid purchaser' });
  expect(r.status).toBe(200);
  expect(r.body.summary.remaining).toBe(0);
  const box = await one('SELECT bills_20, bills_5 FROM cashbox');
  expect(box).toEqual({ bills_20: 3, bills_5: 0 });
});

test('refuses bills the cashbox does not have, a missing note, and overpaying without confirming', async () => {
  expect((await request(app).post('/api/cashbox/reimbursement/pay-cash').send({ bills_100: 1, notes: 'x' })).status).toBe(400);
  expect((await request(app).post('/api/cashbox/reimbursement/pay-cash').send({ bills_20: 1 })).status).toBe(400);
  const over = await request(app).post('/api/cashbox/reimbursement/pay-cash').send({ bills_20: 4, notes: 'x' });
  expect(over.status).toBe(400);
  expect(over.body.needsConfirm).toBe(true);
  expect((await one('SELECT bills_20 FROM cashbox')).bills_20).toBe(5);
});
