// Supplies on a receipt are paid by the chosen program and owed to the purchaser;
// editing or deleting the receipt must not double charge or leave charges behind.
const sqlite3 = require('sqlite3');
const express = require('express');
const request = require('supertest');

let mockDb;
jest.mock('../database', () => ({ getDb: () => mockDb }));

const purchasesRouter = require('../routes/purchases');
const exec = (sql) => new Promise((res, rej) => mockDb.exec(sql, (e) => (e ? rej(e) : res())));
const one = (sql, p = []) => new Promise((res, rej) => mockDb.get(sql, p, (e, r) => (e ? rej(e) : res(r))));
const settle = () => new Promise((r) => setTimeout(r, 200));

const app = express();
app.use(express.json());
app.use('/api/purchases', purchasesRouter);

beforeEach(async () => {
  mockDb = new sqlite3.Database(':memory:');
  await exec(`
    CREATE TABLE menu_items (id INTEGER PRIMARY KEY, name TEXT, price REAL, unit_cost REAL DEFAULT 0, quantity_on_hand INTEGER DEFAULT 0,
      is_liquid INTEGER DEFAULT 0, fill_percentage INTEGER DEFAULT 100, is_supply INTEGER DEFAULT 0, item_type TEXT DEFAULT 'sellable');
    CREATE TABLE purchases (id INTEGER PRIMARY KEY AUTOINCREMENT, vendor TEXT, purchase_date TEXT, subtotal REAL,
      tax REAL, delivery_fee REAL, other_fees REAL, total REAL, notes TEXT, created_by TEXT);
    CREATE TABLE purchase_items (id INTEGER PRIMARY KEY AUTOINCREMENT, purchase_id INTEGER, menu_item_id INTEGER, item_name TEXT,
      quantity INTEGER, line_total REAL, distributed_cost REAL, unit_cost REAL, crv_per_unit REAL DEFAULT 0, crv_total REAL DEFAULT 0,
      charge_program_id INTEGER);
    CREATE TABLE inventory_lots (id INTEGER PRIMARY KEY AUTOINCREMENT, menu_item_id INTEGER, purchase_item_id INTEGER,
      quantity_original REAL, quantity_remaining REAL, unit_cost REAL, is_reimbursable INTEGER, purchase_date DATE);
    CREATE TABLE inventory_transactions (id INTEGER PRIMARY KEY AUTOINCREMENT, menu_item_id INTEGER, transaction_type TEXT,
      quantity_change REAL, unit_cost_at_time REAL, is_reimbursable INTEGER, reference_id INTEGER, notes TEXT, created_by TEXT);
    CREATE TABLE cashbox_programs (id INTEGER PRIMARY KEY, name TEXT, balance REAL DEFAULT 0);
    CREATE TABLE program_transactions (id INTEGER PRIMARY KEY AUTOINCREMENT, program_id INTEGER, transaction_type TEXT, amount REAL,
      session_id INTEGER, reference_id INTEGER, description TEXT, created_by TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE reimbursement_ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, entry_type TEXT, amount REAL, session_id INTEGER,
      reference_id INTEGER, notes TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO menu_items (id, name, price, is_supply) VALUES (1, 'Clorox Wipes', NULL, 1), (2, 'Coke', 2, 0);
    INSERT INTO cashbox_programs (id, name, balance) VALUES (1, 'Football', 100), (2, 'Track', 50);
  `);
});

afterEach(() => new Promise((r) => mockDb.close(r)));

const receipt = (programId, wipesTotal = 6.82) => ({
  vendor: 'Costco', purchaseDate: '2026-12-16',
  items: [
    { menuItemId: 1, itemName: 'Clorox Wipes', quantity: 2, lineTotal: wipesTotal, chargeProgramId: programId },
    { menuItemId: 2, itemName: 'Coke', quantity: 24, lineTotal: 11.52 }
  ]
});
const state = async () => ({
  football: (await one('SELECT balance FROM cashbox_programs WHERE id = 1')).balance,
  track: (await one('SELECT balance FROM cashbox_programs WHERE id = 2')).balance,
  owed: (await one("SELECT COALESCE(SUM(amount), 0) as t FROM reimbursement_ledger WHERE entry_type = 'supply_owed'")).t,
  charges: (await one("SELECT COUNT(*) as n FROM program_transactions WHERE transaction_type = 'supply'")).n
});

test('a supply line charges its program and is owed to the purchaser; stock lines are not', async () => {
  const r = await request(app).post('/api/purchases').send(receipt(1));
  expect(r.status).toBe(201);
  await settle();
  const s = await state();
  expect(s.football).toBeCloseTo(100 - 6.82, 2);
  expect(s.track).toBe(50);
  expect(s.owed).toBeCloseTo(6.82, 2);
  expect(s.charges).toBe(1);
});

test('editing the receipt moves the charge instead of adding a second one', async () => {
  const r = await request(app).post('/api/purchases').send(receipt(1));
  await settle();
  await request(app).put(`/api/purchases/${r.body.id}`).send(receipt(2, 10));
  await settle();
  const s = await state();
  expect(s.football).toBeCloseTo(100, 2);
  expect(s.track).toBeCloseTo(40, 2);
  expect(s.owed).toBeCloseTo(10, 2);
  expect(s.charges).toBe(1);
});

test('deleting the receipt gives the money back and clears what is owed', async () => {
  const r = await request(app).post('/api/purchases').send(receipt(1));
  await settle();
  await request(app).delete(`/api/purchases/${r.body.id}`);
  await settle();
  const s = await state();
  expect(s.football).toBeCloseTo(100, 2);
  expect(s.owed).toBe(0);
  expect(s.charges).toBe(0);
});
