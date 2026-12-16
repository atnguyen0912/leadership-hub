/**
 * Re-cost past sales that were booked at $0 because no inventory lot covered
 * them, using the item's last priced lot (receipt line cost / quantity bought)
 * as of the sale date - the same rule new sales now follow (routes/orders.js).
 *
 * For each $0 sale record (inventory_transactions, type 'sale') it picks:
 *   1. the latest priced lot bought on or before the sale date, else
 *   2. the earliest priced lot bought after it, else
 *   3. the item's stored unit_cost.
 *
 * It leaves alone, and lists:
 *   - items bought by the container (bulk ingredients, jars, liquids): one
 *     container price is not a per-sale cost; bulk cost is booked at close.
 *   - costs above the item's selling price: almost always a receipt with Qty
 *     entered as packs. Fix the receipt, then re-run.
 *   - items with no receipt price at all.
 *   - sale records that cannot be tied to exactly one order, and orders whose
 *     cost was already changed some other way (e.g. "Recalculate COGS").
 *
 * Then per order: cogs_total += added cost. Per closed session: profit drops by
 * the added cost, the program balance moves with it, and a 'cogs_owed' ledger
 * adjustment is posted - the same bookkeeping as POST /recalculate-cogs.
 *
 * Re-running is safe: re-costed records are no longer $0, so they are skipped.
 *
 * Dry run by default - prints what would change and writes nothing.
 *   DB_PATH=/data/leadership.db node server/scripts/backfill-unlotted-cogs.js
 *   DB_PATH=/data/leadership.db node server/scripts/backfill-unlotted-cogs.js --apply
 */
const database = require('../database');
const { get, all, transaction } = require('../db-utils');
const { RECOST_LEDGER_NOTE } = require('../utils/recost');

const APPLY = process.argv.includes('--apply');
const MATCH_WINDOW_SECONDS = 2;
const round2 = (n) => Math.round(n * 100) / 100;
const money = (n) => (n < 0 ? '-' : '') + '$' + Math.abs(n).toFixed(2);
const pad = (s, n) => String(s).padEnd(n);
const lpad = (s, n) => String(s).padStart(n);

const isContainerItem = (item) =>
  item.item_type === 'bulk_ingredient' || !!item.is_liquid || (item.servings_per_container || 0) > 0;

async function main() {
  await database.initialize();
  // migrations run detached from initialize(); let them land before reading
  await new Promise((r) => setTimeout(r, 3000));

  const items = new Map((await all('SELECT * FROM menu_items')).map((m) => [m.id, m]));
  const lotsByItem = new Map();
  for (const lot of await all(
    `SELECT menu_item_id, unit_cost, is_reimbursable, purchase_date FROM inventory_lots
     WHERE unit_cost > 0 ORDER BY purchase_date ASC, id ASC`
  )) {
    if (!lotsByItem.has(lot.menu_item_id)) lotsByItem.set(lot.menu_item_id, []);
    lotsByItem.get(lot.menu_item_id).push(lot);
  }

  // Which order items can produce a sale record for a menu item (directly or as a component)
  const compCols = (await all('PRAGMA table_info(menu_item_components)')).map((c) => c.name);
  const parentCol = compCols.includes('menu_item_id') ? 'menu_item_id' : 'composite_item_id';
  const parentsOf = new Map();
  for (const c of await all(`SELECT ${parentCol} as parent, component_item_id FROM menu_item_components`)) {
    if (!parentsOf.has(c.component_item_id)) parentsOf.set(c.component_item_id, new Set());
    parentsOf.get(c.component_item_id).add(c.parent);
  }

  const sessions = new Map(
    (await all('SELECT id, name, status, program_id, profit, created_at, COALESCE(is_test, 0) as is_test FROM concession_sessions'))
      .map((s) => [s.id, s])
  );
  const orders = await all(
    `SELECT id, session_id, created_at, cogs_total, cogs_reimbursable, cogs_pending, COALESCE(is_comp, 0) as is_comp,
            CAST(strftime('%s', created_at) AS INTEGER) as ts
     FROM orders`
  );
  const ordersBySession = new Map();
  for (const o of orders) {
    if (!ordersBySession.has(o.session_id)) ordersBySession.set(o.session_id, []);
    ordersBySession.get(o.session_id).push(o);
  }
  const orderItems = new Map();
  for (const oi of await all('SELECT order_id, menu_item_id FROM order_items')) {
    if (!orderItems.has(oi.order_id)) orderItems.set(oi.order_id, new Set());
    orderItems.get(oi.order_id).add(oi.menu_item_id);
  }

  const sales = await all(
    `SELECT id, menu_item_id, session_id, -quantity_change as quantity, unit_cost_at_time, created_at,
            date(created_at) as sale_date, CAST(strftime('%s', created_at) AS INTEGER) as ts
     FROM inventory_transactions WHERE transaction_type = 'sale' ORDER BY id`
  );

  const skipped = { noSession: 0, testSession: 0, unmatched: 0, ambiguous: 0 };
  const flagged = new Map(); // item name -> { reason, units }
  const flag = (item, reason, units) => {
    const key = `${item ? item.name : 'unknown item'}|${reason}`;
    const f = flagged.get(key) || { name: item ? item.name : 'unknown item', reason, units: 0 };
    f.units += units;
    flagged.set(key, f);
  };

  // 1. Tie every sale record to its order, so order totals can be checked
  const saleOrder = new Map();
  const oldTxCostByOrder = new Map();
  for (const s of sales) {
    if (s.session_id == null) { skipped.noSession++; continue; }
    const session = sessions.get(s.session_id);
    if (!session || session.is_test) { skipped.testSession++; continue; }

    const parents = parentsOf.get(s.menu_item_id) || new Set();
    const candidates = (ordersBySession.get(s.session_id) || []).filter((o) => {
      if (Math.abs(o.ts - s.ts) > MATCH_WINDOW_SECONDS) return false;
      const its = orderItems.get(o.id) || new Set();
      return its.has(s.menu_item_id) || [...parents].some((p) => its.has(p));
    });
    if (candidates.length === 0) { skipped.unmatched++; continue; }
    candidates.sort((a, b) => Math.abs(a.ts - s.ts) - Math.abs(b.ts - s.ts));
    if (candidates.length > 1 && Math.abs(candidates[0].ts - s.ts) === Math.abs(candidates[1].ts - s.ts)) {
      skipped.ambiguous++;
      continue;
    }
    const order = candidates[0];
    saleOrder.set(s.id, order);
    oldTxCostByOrder.set(order.id, (oldTxCostByOrder.get(order.id) || 0) + s.quantity * (s.unit_cost_at_time || 0));
  }

  // Orders whose cost no longer matches their sale records were re-costed some
  // other way already; adding to them would double count.
  const changedElsewhere = new Set();
  for (const o of orders) {
    if (oldTxCostByOrder.has(o.id) && Math.abs((o.cogs_total || 0) - oldTxCostByOrder.get(o.id)) > 0.01) {
      changedElsewhere.add(o.id);
    }
  }

  // 2. Price each $0 sale record
  const fixes = []; // { sale, order, unitCost, reimbursable, source }
  let changedElsewhereUnits = 0;
  for (const s of sales) {
    if (s.unit_cost_at_time > 0) continue;
    const order = saleOrder.get(s.id);
    if (!order) continue;
    const item = items.get(s.menu_item_id);
    if (!item) { flag(null, 'item no longer exists', s.quantity); continue; }
    if (isContainerItem(item)) { flag(item, 'bought by the container - cost booked at session close', s.quantity); continue; }
    if (changedElsewhere.has(order.id)) { changedElsewhereUnits += s.quantity; continue; }

    const lots = lotsByItem.get(s.menu_item_id) || [];
    const before = lots.filter((l) => l.purchase_date && l.purchase_date <= s.sale_date);
    let lot = before.length ? before[before.length - 1] : lots[0];
    let unitCost = lot ? lot.unit_cost : 0;
    let reimbursable = lot ? (lot.is_reimbursable ? 1 : 0) : 1;
    let source = lot ? `lot ${lot.purchase_date}` : '';
    if (!lot && item.unit_cost > 0) { unitCost = item.unit_cost; source = 'item cost'; }
    if (!(unitCost > 0)) { flag(item, 'no receipt price yet', s.quantity); continue; }
    if (item.price > 0 && unitCost > item.price) {
      flag(item, `last receipt says ${money(unitCost)} each but it sells for ${money(item.price)} - fix that receipt's Qty`, s.quantity);
      continue;
    }
    fixes.push({ sale: s, order, item, unitCost, reimbursable, source });
  }

  // 3. Roll up per order, per session, per program
  const orderAdds = new Map();
  for (const f of fixes) {
    const add = f.sale.quantity * f.unitCost;
    const a = orderAdds.get(f.order.id) || { order: f.order, cost: 0, reimbursable: 0 };
    a.cost += add;
    if (f.reimbursable) a.reimbursable += add;
    orderAdds.set(f.order.id, a);
  }
  const sessionAdds = new Map();
  for (const a of orderAdds.values()) {
    sessionAdds.set(a.order.session_id, (sessionAdds.get(a.order.session_id) || 0) + a.cost);
  }
  const byItem = new Map();
  for (const f of fixes) {
    const r = byItem.get(f.item.name) || { units: 0, cost: 0, unitCosts: new Set() };
    r.units += f.sale.quantity;
    r.cost += f.sale.quantity * f.unitCost;
    r.unitCosts.add(money(f.unitCost));
    byItem.set(f.item.name, r);
  }

  // 4. Report
  const totalAdded = round2([...orderAdds.values()].reduce((t, a) => t + a.cost, 0));
  console.log(`\nSale records costed at $0: ${sales.filter((s) => !(s.unit_cost_at_time > 0)).length} of ${sales.length}`);
  console.log(`Re-costed by this run:     ${fixes.length} records, ${fixes.reduce((t, f) => t + f.sale.quantity, 0)} units, ${money(totalAdded)} of cost added\n`);

  const compAdded = round2([...orderAdds.values()].filter((a) => a.order.is_comp).reduce((t, a) => t + a.cost, 0));
  const compOrders = [...orderAdds.values()].filter((a) => a.order.is_comp).length;
  console.log(`  of which comped items:   ${money(compAdded)} across ${compOrders} comp orders`);
  console.log(`  of which paid sales:     ${money(round2(totalAdded - compAdded))}\n`);

  console.log('By item:');
  for (const [name, r] of [...byItem.entries()].sort((a, b) => b[1].cost - a[1].cost)) {
    console.log(`  ${pad(name, 26)} ${lpad(r.units, 5)} units at ${pad([...r.unitCosts].join(' / '), 14)} ${lpad(money(r.cost), 9)}`);
  }

  console.log('\nBy session (closed sessions have profit restated):');
  const programDeltas = new Map();
  const sessionRows = [...sessionAdds.entries()]
    .map(([id, add]) => ({ s: sessions.get(id), add: round2(add) }))
    .sort((a, b) => a.s.id - b.s.id);
  for (const { s, add } of sessionRows) {
    const closed = s.status === 'closed';
    const profit = s.profit || 0;
    console.log(
      `  #${lpad(s.id, 3)} ${pad((s.name || '').slice(0, 34), 34)} ${pad(s.status, 9)} ` +
      (closed ? `profit ${lpad(money(profit), 9)} -> ${lpad(money(round2(profit - add)), 9)}` : `${lpad('', 29)}`) +
      `  cost +${money(add)}`
    );
    if (closed && s.program_id) programDeltas.set(s.program_id, round2((programDeltas.get(s.program_id) || 0) - add));
  }

  if (programDeltas.size) {
    console.log('\nProgram balances:');
    for (const [programId, delta] of programDeltas) {
      const p = await get('SELECT name, balance FROM cashbox_programs WHERE id = ?', [programId]);
      const from = round2((p && p.balance) || 0);
      console.log(`  ${pad((p && p.name) || 'program ' + programId, 30)} ${lpad(money(from), 10)} -> ${lpad(money(round2(from + delta)), 10)}  (${money(delta)})`);
    }
  }

  if (flagged.size) {
    console.log('\nLeft at $0 - needs a person:');
    for (const f of [...flagged.values()].sort((a, b) => b.units - a.units)) {
      console.log(`  ${pad(f.name, 26)} ${lpad(f.units, 5)} units  ${f.reason}`);
    }
  }
  console.log('\nNot touched:');
  console.log(`  ${skipped.noSession} sale records with no session (older app version)`);
  console.log(`  ${skipped.unmatched + skipped.ambiguous} sale records not tied to exactly one order`);
  console.log(`  ${changedElsewhereUnits} units in orders already re-costed another way (e.g. Recalculate COGS)`);

  if (!APPLY) {
    console.log('\nDry run - nothing written. Re-run with --apply to commit these changes.');
    return;
  }

  // 5. Apply everything in one transaction
  await transaction(async ({ run: txRun }) => {
    for (const f of fixes) {
      await txRun(
        `UPDATE inventory_transactions SET unit_cost_at_time = ?, notes = COALESCE(notes, '') || ? WHERE id = ? AND COALESCE(unit_cost_at_time, 0) = 0`,
        [f.unitCost, ` [re-costed from ${f.source}]`, f.sale.id]
      );
    }
    for (const a of orderAdds.values()) {
      await txRun(
        `UPDATE orders SET cogs_total = COALESCE(cogs_total, 0) + ?, cogs_reimbursable = COALESCE(cogs_reimbursable, 0) + ?, cogs_pending = 0 WHERE id = ?`,
        [a.cost, a.reimbursable, a.order.id]
      );
    }
    for (const { s, add } of sessionRows) {
      if (s.status !== 'closed' || add === 0) continue;
      await txRun('UPDATE concession_sessions SET profit = COALESCE(profit, 0) - ? WHERE id = ?', [add, s.id]);
      if (s.program_id) {
        await txRun('UPDATE cashbox_programs SET balance = balance - ? WHERE id = ?', [add, s.program_id]);
      }
      await txRun(
        `INSERT INTO reimbursement_ledger (entry_type, amount, session_id, notes)
         VALUES ('cogs_owed', ?, ?, ?)`,
        [add, s.id, RECOST_LEDGER_NOTE]
      );
    }
  });
  console.log(`\nApplied: ${fixes.length} sale records, ${orderAdds.size} orders, ${sessionRows.length} sessions.`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Backfill failed:', err.message);
    process.exit(1);
  });
