/**
 * Per-item cost facts shown on the Menu and used for "receipt needed" reminders.
 *
 * lastUnitCost  - cost per item from the most recent priced receipt lot (the
 *                 same figure sales fall back to when no lot covers them),
 *                 else the item's stored unit_cost.
 * unitsSold     - units recorded as sold.
 * unitsReceived - units entered on receipts.
 * receiptNeeded - units sold that no receipt accounts for (sold - received).
 *                 Entering the missing receipt brings it back to 0.
 * Only stock that is bought and sold by the unit is checked: not supplies,
 * bulk ingredients (bought by the container) or composite items.
 */
const { all } = require('../db-utils');

async function itemCosts() {
  const rows = await all(
    `SELECT m.id, m.name, m.price, m.item_type, COALESCE(m.is_supply, 0) as is_supply,
            COALESCE((SELECT l.unit_cost FROM inventory_lots l WHERE l.menu_item_id = m.id AND l.unit_cost > 0
                      ORDER BY l.purchase_date DESC, l.id DESC LIMIT 1), m.unit_cost, 0) as last_unit_cost,
            (SELECT MAX(l.purchase_date) FROM inventory_lots l WHERE l.menu_item_id = m.id) as last_receipt_date,
            (SELECT COALESCE(-SUM(t.quantity_change), 0) FROM inventory_transactions t
              WHERE t.menu_item_id = m.id AND t.transaction_type = 'sale') as units_sold,
            (SELECT COALESCE(SUM(l.quantity_original), 0) FROM inventory_lots l WHERE l.menu_item_id = m.id) as units_received
     FROM menu_items m`
  );
  const byId = new Map();
  for (const r of rows) {
    const checked = !r.is_supply && !['bulk_ingredient', 'composite'].includes(r.item_type);
    byId.set(r.id, {
      lastUnitCost: Math.round((r.last_unit_cost || 0) * 100) / 100,
      lastReceiptDate: r.last_receipt_date || null,
      unitsSold: r.units_sold,
      unitsReceived: r.units_received,
      receiptNeeded: checked ? Math.max(0, Math.round(r.units_sold - r.units_received)) : 0
    });
  }
  return byId;
}

async function receiptsNeeded() {
  const costs = await itemCosts();
  const names = new Map((await all('SELECT id, name FROM menu_items')).map((r) => [r.id, r.name]));
  return [...costs.entries()]
    .filter(([, c]) => c.receiptNeeded > 0)
    .map(([id, c]) => ({ id, name: names.get(id), ...c }))
    .sort((a, b) => b.receiptNeeded - a.receiptNeeded);
}

module.exports = { itemCosts, receiptsNeeded };
