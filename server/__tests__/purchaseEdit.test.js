// Editing a receipt must not bring units that were already sold back into stock.
const sqlite3 = require('sqlite3');
const express = require('express');
const request = require('supertest');

let mockDb;
jest.mock('../database', () => ({ getDb: () => mockDb }));

const purchasesRouter = require('../routes/purchases');
const exec = (sql) => new Promise((res, rej) => mockDb.exec(sql, (e) => (e ? rej(e) : res())));
const all = (sql, p = []) => new Promise((res, rej) => mockDb.all(sql, p, (e, r) => (e ? rej(e) : res(r))));
const settle = () => new Promise((r) => setTimeout(r, 150));

const app = express();
app.use(express.json());
app.use('/api/purchases', purchasesRouter);

beforeEach(async () => {
  mockDb = new sqlite3.Database(':memory:');
  await exec(`
    CREATE TABLE menu_items (id INTEGER PRIMARY KEY, name TEXT, price REAL, unit_cost REAL DEFAULT 0,
      quantity_on_hand INTEGER DEFAULT 0, is_liquid INTEGER DEFAULT 0, fill_percentage INTEGER DEFAULT 100,
      is_supply INTEGER DEFAULT 0, item_type TEXT DEFAULT 'sellable');
    CREATE TABLE purchases (id INTEGER PRIMARY KEY AUTOINCREMENT, vendor TEXT, purchase_date TEXT, subtotal REAL,
      tax REAL, delivery_fee REAL, other_fees REAL, total REAL, notes TEXT, created_by TEXT);
    CREATE TABLE purchase_items (id INTEGER PRIMARY KEY AUTOINCREMENT, purchase_id INTEGER, menu_item_id INTEGER,
      item_name TEXT, quantity INTEGER, line_total REAL, distributed_cost REAL, unit_cost REAL,
      crv_per_unit REAL DEFAULT 0, crv_total REAL DEFAULT 0, charge_program_id INTEGER);
    CREATE TABLE inventory_lots (id INTEGER PRIMARY KEY AUTOINCREMENT, menu_item_id INTEGER, purchase_item_id INTEGER,
      quantity_original REAL, quantity_remaining REAL, unit_cost REAL, is_reimbursable INTEGER, purchase_date DATE);
    CREATE TABLE inventory_transactions (id INTEGER PRIMARY KEY AUTOINCREMENT, menu_item_id INTEGER, transaction_type TEXT,
      quantity_change REAL, unit_cost_at_time REAL, is_reimbursable INTEGER, reference_id INTEGER, notes TEXT, created_by TEXT);
    CREATE TABLE cashbox_programs (id INTEGER PRIMARY KEY, name TEXT, balance REAL DEFAULT 0);
    CREATE TABLE program_transactions (id INTEGER PRIMARY KEY AUTOINCREMENT, program_id INTEGER, transaction_type TEXT, amount REAL,
      session_id INTEGER, reference_id INTEGER, description TEXT, created_by TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE reimbursement_ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, entry_type TEXT, amount REAL, session_id INTEGER,
      reference_id INTEGER, notes TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO menu_items (id, name, price) VALUES (1, 'Shrimp Maruchan', 2);
  `);
});

afterEach(() => new Promise((r) => mockDb.close(r)));

const receipt = (quantity) => ({
  vendor: 'Costco', purchaseDate: '2026-11-20',
  items: [{ menuItemId: 1, itemName: 'Shrimp Maruchan', quantity, lineTotal: 11.99 }]
});

test('correcting Qty 1 -> 12 after one cup sold leaves 11 in stock at the corrected cost', async () => {
  const created = await request(app).post('/api/purchases').send(receipt(1));
  expect(created.status).toBe(201);
  await settle();
  // one cup sold from that lot
  await exec('UPDATE inventory_lots SET quantity_remaining = 0; UPDATE menu_items SET quantity_on_hand = 0;');

  const edited = await request(app).put(`/api/purchases/${created.body.id}`).send(receipt(12));
  expect(edited.status).toBe(200);
  await settle();

  const lots = await all('SELECT quantity_original, quantity_remaining, unit_cost FROM inventory_lots');
  expect(lots).toHaveLength(1);
  expect(lots[0].quantity_original).toBe(12);
  expect(lots[0].quantity_remaining).toBe(11);
  expect(lots[0].unit_cost).toBeCloseTo(1.0, 2);
  const [item] = await all('SELECT quantity_on_hand FROM menu_items WHERE id = 1');
  expect(item.quantity_on_hand).toBe(11);
});

test('editing a receipt nothing was sold from keeps the full quantity', async () => {
  const created = await request(app).post('/api/purchases').send(receipt(12));
  await settle();
  await request(app).put(`/api/purchases/${created.body.id}`).send({ ...receipt(12), vendor: 'Costco Business' });
  await settle();
  const [lot] = await all('SELECT quantity_remaining FROM inventory_lots');
  expect(lot.quantity_remaining).toBe(12);
});
