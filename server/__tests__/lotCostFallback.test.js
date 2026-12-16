// Sales that outrun the inventory lots must be costed at the last priced lot,
// not $0, so session profit is not overstated.
const sqlite3 = require('sqlite3');

let mockDb;
jest.mock('../db-utils', () => {
  const wrap = (method) => (sql, params = []) =>
    new Promise((resolve, reject) => {
      mockDb[method](sql, params, function (err, rows) {
        if (err) return reject(err);
        resolve(method === 'run' ? { lastID: this.lastID, changes: this.changes } : rows);
      });
    });
  return {
    run: wrap('run'),
    get: wrap('get'),
    all: wrap('all'),
    transaction: async (fn) => fn({ run: wrap('run'), get: wrap('get'), all: wrap('all') }),
  };
});

const { deductFromLots, getLastPricedUnitCost } = require('../routes/orders');
const { run, get } = require('../db-utils');

beforeEach(async () => {
  mockDb = new sqlite3.Database(':memory:');
  await run(`CREATE TABLE menu_items (id INTEGER PRIMARY KEY, name TEXT, unit_cost REAL DEFAULT 0)`);
  await run(`CREATE TABLE inventory_lots (
    id INTEGER PRIMARY KEY AUTOINCREMENT, menu_item_id INTEGER NOT NULL, purchase_item_id INTEGER,
    quantity_original REAL NOT NULL DEFAULT 0, quantity_remaining REAL NOT NULL DEFAULT 0,
    unit_cost REAL NOT NULL DEFAULT 0, is_reimbursable INTEGER DEFAULT 0, purchase_date DATE)`);
  await run(`INSERT INTO menu_items (id, name, unit_cost) VALUES (1, 'Chips', 0), (2, 'Water', 0)`);
});

afterEach(() => new Promise((r) => mockDb.close(r)));

const lot = (item, original, remaining, cost, date) =>
  run(
    `INSERT INTO inventory_lots (menu_item_id, quantity_original, quantity_remaining, unit_cost, is_reimbursable, purchase_date)
     VALUES (?, ?, ?, ?, 1, ?)`,
    [item, original, remaining, cost, date]
  );

test('lots cover the sale: plain FIFO, unchanged', async () => {
  await lot(1, 10, 2, 0.4, '2026-09-01');
  await lot(1, 10, 10, 0.5, '2026-10-01');
  const r = await deductFromLots(1, 5);
  expect(r.totalCost).toBeCloseTo(2 * 0.4 + 3 * 0.5);
  expect(r.unlottedQuantity).toBe(0);
});

test('all lots used up: units cost the last priced lot, not $0', async () => {
  await lot(1, 24, 0, 0.45, '2026-09-01');
  await lot(1, 24, 0, 0.5, '2026-10-01');
  const r = await deductFromLots(1, 4);
  expect(r.totalCost).toBeCloseTo(4 * 0.5);
  expect(r.reimbursableCost).toBeCloseTo(4 * 0.5);
  expect(r.unlottedQuantity).toBe(4);
});

test('sale outruns the lots: covered part at lot cost, rest at last priced lot', async () => {
  await lot(1, 24, 1, 0.45, '2026-09-01');
  await lot(1, 12, 0, 0.6, '2026-11-01');
  const r = await deductFromLots(1, 3);
  expect(r.totalCost).toBeCloseTo(1 * 0.45 + 2 * 0.6);
  expect(r.quantityDeducted).toBe(1);
  const left = await get('SELECT SUM(quantity_remaining) q FROM inventory_lots WHERE menu_item_id = 1');
  expect(left.q).toBe(0);
});

test('unpriced lot uses the last priced lot', async () => {
  await lot(1, 24, 0, 0.5, '2026-09-01');
  await lot(1, 5, 5, 0, '2026-10-01');
  const r = await deductFromLots(1, 2);
  expect(r.totalCost).toBeCloseTo(2 * 0.5);
});

test('no lot history: falls back to the item unit cost, then $0', async () => {
  await run('UPDATE menu_items SET unit_cost = 1.25 WHERE id = 2');
  expect((await getLastPricedUnitCost(2)).unitCost).toBe(1.25);
  expect((await deductFromLots(2, 2)).totalCost).toBeCloseTo(2.5);
  expect((await deductFromLots(1, 2)).totalCost).toBe(0);
});

test('last priced lot is per item', async () => {
  await lot(1, 10, 0, 0.5, '2026-10-01');
  await lot(2, 10, 0, 0.99, '2026-11-01');
  expect((await getLastPricedUnitCost(1)).unitCost).toBe(0.5);
});
