/**
 * Books check: read-only audit that every dollar of cost lands somewhere -
 * profit, reimbursement or a recorded loss - and that the records agree with
 * each other. Built for human error: each finding says what to fix.
 *
 * Severity:
 *   error   - money is missing or double counted; profit/owed figures are wrong
 *   warning - records disagree or look like a data-entry mistake
 *   info    - not wrong, but a cost that no figure currently carries
 *
 * Used by server/scripts/books-check.js and GET /api/admin/books-check.
 */
const { get, all } = require('../db-utils');
const programLedger = require('./programLedger');
const { reimbursementSummary } = require('./reimbursement');

const r2 = (n) => Math.round((n || 0) * 100) / 100;
const money = (n) => (n < 0 ? '-' : '') + '$' + Math.abs(r2(n)).toFixed(2);
const CASH_TOLERANCE = 1.0; // drawer counts within $1 are treated as matching

async function runBooksCheck() {
  const findings = [];
  const add = (f) => findings.push({ items: [], ...f, amount: r2(f.amount || 0) });
  const live = `COALESCE(cs.is_test, 0) = 0`;

  // 1. Sales booked at $0 cost
  const zero = await get(
    `SELECT COUNT(*) as n, COALESCE(SUM(-t.quantity_change), 0) as units
     FROM inventory_transactions t LEFT JOIN concession_sessions cs ON cs.id = t.session_id
     WHERE t.transaction_type = 'sale' AND COALESCE(t.unit_cost_at_time, 0) = 0 AND (t.session_id IS NULL OR ${live})`
  );
  if (zero.n > 0) {
    const byItem = await all(
      `SELECT m.name, SUM(-t.quantity_change) as units,
              (SELECT COUNT(*) FROM inventory_lots l WHERE l.menu_item_id = m.id AND l.unit_cost > 0) as priced_lots,
              m.item_type
       FROM inventory_transactions t JOIN menu_items m ON m.id = t.menu_item_id
       WHERE t.transaction_type = 'sale' AND COALESCE(t.unit_cost_at_time, 0) = 0
       GROUP BY m.id ORDER BY units DESC`
    );
    add({
      key: 'zero_cost_sales', severity: 'error',
      title: `${zero.units} units sold at $0 cost`,
      detail: 'Profit is overstated by the cost of these. Items with a receipt price: run backfill-unlotted-cogs.js. Items with no receipt yet: enter their receipt, then run it.',
      items: byItem.map((r) => `${r.name}: ${r.units} units${r.priced_lots ? '' : ' - no receipt price yet'}${r.item_type === 'bulk_ingredient' ? ' (bulk: costed at close)' : ''}`)
    });
  }

  // 2. Orders waiting for cost
  const pending = await get(
    `SELECT COUNT(*) as n, COUNT(DISTINCT o.session_id) as sessions FROM orders o
     JOIN concession_sessions cs ON cs.id = o.session_id WHERE o.cogs_pending = 1 AND ${live}`
  );
  if (pending.n > 0) {
    add({
      key: 'pending_cogs', severity: 'warning',
      title: `${pending.n} orders in ${pending.sessions} sessions still waiting for a cost`,
      detail: 'Use Recalculate COGS on those sessions once their items have a receipt price.'
    });
  }

  // 3. Closed-session profit must equal revenue - (order cost + bulk cost)
  const sessions = await all(
    `SELECT cs.id, cs.name, cs.program_id, COALESCE(cs.profit, 0) as profit, COALESCE(cs.bulk_cogs, 0) as bulk_cogs,
            COALESCE(cs.start_total, 0) as start_total, COALESCE(cs.end_total, 0) as end_total,
            (SELECT COALESCE(SUM(COALESCE(final_total, subtotal)), 0) FROM orders o WHERE o.session_id = cs.id) as revenue,
            (SELECT COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN COALESCE(final_total, subtotal) ELSE 0 END), 0) FROM orders o WHERE o.session_id = cs.id) as cash_revenue,
            (SELECT COALESCE(SUM(COALESCE(cogs_total, 0)), 0) FROM orders o WHERE o.session_id = cs.id) as order_cogs,
            (SELECT COALESCE(SUM(amount), 0) FROM reimbursement_ledger rl WHERE rl.session_id = cs.id AND rl.entry_type = 'cogs_owed') as owed_posted,
            (SELECT COUNT(*) FROM losses l WHERE l.session_id = cs.id AND l.loss_type IN ('cash_shortage', 'cash_overage', 'cash_discrepancy')) as cash_losses,
            (SELECT COUNT(*) FROM inventory_transactions t WHERE t.session_id = cs.id AND t.transaction_type = 'bulk_usage') as bulk_uses
     FROM concession_sessions cs WHERE cs.status = 'closed' AND ${live} ORDER BY cs.id`
  );
  const profitOff = sessions.filter((s) => Math.abs(r2(s.revenue - s.order_cogs - s.bulk_cogs) - r2(s.profit)) >= 0.01);
  if (profitOff.length) {
    add({
      key: 'profit_mismatch', severity: 'error',
      title: `${profitOff.length} closed sessions whose saved profit doesn't match their orders`,
      detail: 'Saved profit should be revenue minus order cost minus bulk cost. The difference changed program balances too.',
      amount: profitOff.reduce((t, s) => t + (s.profit - (s.revenue - s.order_cogs - s.bulk_cogs)), 0),
      items: profitOff.map((s) => `#${s.id} ${s.name}: saved ${money(s.profit)}, orders say ${money(s.revenue - s.order_cogs - s.bulk_cogs)}`)
    });
  }

  // 4. What the purchaser is owed must follow the cost of what was sold
  const owedOff = sessions.filter((s) => Math.abs(r2(s.owed_posted) - r2(s.order_cogs)) >= 0.01);
  if (owedOff.length) {
    add({
      key: 'owed_mismatch', severity: 'error',
      title: `${owedOff.length} sessions where "owed back" doesn't match the cost of goods sold`,
      detail: 'The reimbursement ledger should carry each session\'s order cost.',
      amount: owedOff.reduce((t, s) => t + (s.order_cogs - s.owed_posted), 0),
      items: owedOff.map((s) => `#${s.id} ${s.name}: ledger ${money(s.owed_posted)}, order cost ${money(s.order_cogs)}`)
    });
  }

  // 5. Cash drawer differences nobody recorded
  const cashOff = sessions
    .map((s) => ({ ...s, variance: r2(s.end_total - (s.start_total + s.cash_revenue)) }))
    .filter((s) => Math.abs(s.variance) > CASH_TOLERANCE && s.cash_losses === 0);
  if (cashOff.length) {
    const short = cashOff.filter((s) => s.variance < 0);
    add({
      key: 'cash_variance_unrecorded', severity: 'warning',
      title: `${cashOff.length} sessions where the drawer count didn't match cash sales, with no loss recorded`,
      detail: 'Short = cash missing for recorded sales; over = sales that were never rung up. Record each as a loss (or note why), so it is settled to a program, ASB or the purchaser.',
      amount: short.reduce((t, s) => t + s.variance, 0),
      items: cashOff.map((s) => `#${s.id} ${s.name}: ${s.variance < 0 ? 'short' : 'over'} ${money(Math.abs(s.variance))}`)
    });
  }

  // 6. Bulk ingredients used but no container cost booked
  const bulkMissing = sessions.filter((s) => s.bulk_uses > 0 && s.bulk_cogs === 0);
  if (bulkMissing.length) {
    add({
      key: 'bulk_not_costed', severity: 'warning',
      title: `${bulkMissing.length} sessions used bulk ingredients (cheese, jalapeños) but booked no container cost`,
      detail: 'Count containers at session close so bulk cost reaches profit.',
      items: bulkMissing.map((s) => `#${s.id} ${s.name}`)
    });
  }

  // 7. Program balances must be explained by records
  const programs = await all('SELECT id FROM cashbox_programs');
  const unexplained = [];
  for (const p of programs) {
    const h = await programLedger.history(p.id);
    if (h && Math.abs(h.unrecorded) >= 0.01) unexplained.push({ name: h.program.name, amount: h.unrecorded, balance: h.balance });
  }
  if (unexplained.length) {
    add({
      key: 'program_unexplained', severity: 'warning',
      title: `${unexplained.length} program balances include money no record explains`,
      detail: 'Usually opening balances or changes made before deposits/withdrawals were logged. Confirm each with whoever manages the program, then log it as a deposit or withdrawal note.',
      amount: unexplained.reduce((t, u) => t + u.amount, 0),
      items: unexplained.map((u) => `${u.name}: ${money(u.amount)} of ${money(u.balance)}`)
    });
  }

  // 8. Stock sold at cost vs receipts entered
  const receipts = await get(
    `SELECT COALESCE(SUM(pi.distributed_cost), 0) as stock FROM purchase_items pi
     JOIN menu_items m ON m.id = pi.menu_item_id WHERE COALESCE(m.is_supply, 0) = 0 OR m.item_type = 'bulk_ingredient'`
  );
  const used = await get(
    `SELECT (SELECT COALESCE(SUM(COALESCE(o.cogs_total, 0)), 0) FROM orders o JOIN concession_sessions cs ON cs.id = o.session_id WHERE ${live})
          + (SELECT COALESCE(SUM(COALESCE(bulk_cogs, 0)), 0) FROM concession_sessions cs WHERE ${live}) as cost_used,
            (SELECT COALESCE(SUM(quantity_remaining * unit_cost), 0) FROM inventory_lots) as on_hand`
  );
  const gap = r2(used.cost_used + used.on_hand - receipts.stock);
  if (gap > 1) {
    add({
      key: 'missing_receipts', severity: 'warning',
      title: `About ${money(gap)} more stock was used than receipts account for`,
      detail: `Cost used ${money(used.cost_used)} + stock still in lots ${money(used.on_hand)} vs receipts ${money(receipts.stock)}. Some purchases were never entered (or entered with the wrong Qty). Until they are, whoever bought them can't be reimbursed for them.`,
      amount: gap
    });
  }

  // 9. Receipt lines that can't be right
  const badLines = await all(
    `SELECT p.purchase_date, p.vendor, pi.item_name, pi.quantity, pi.unit_cost, m.price
     FROM purchase_items pi JOIN purchases p ON p.id = pi.purchase_id JOIN menu_items m ON m.id = pi.menu_item_id
     WHERE m.price > 0 AND pi.unit_cost > m.price AND COALESCE(m.item_type, 'sellable') NOT IN ('bulk_ingredient')
       AND COALESCE(m.is_liquid, 0) = 0 AND COALESCE(m.servings_per_container, 0) = 0`
  );
  if (badLines.length) {
    add({
      key: 'receipt_qty_suspect', severity: 'warning',
      title: `${badLines.length} receipt lines cost more per item than the item sells for`,
      detail: 'Almost always Qty entered as packs instead of items. Edit the receipt (Qty = individual items).',
      items: badLines.map((l) => `${l.purchase_date} ${l.vendor || ''}: ${l.item_name} Qty ${l.quantity} at ${money(l.unit_cost)} each, sells for ${money(l.price)}`)
    });
  }

  // 10. Receipt lines not linked to an item
  const unlinked = await get(
    `SELECT COUNT(*) as n, COALESCE(SUM(distributed_cost), 0) as cost FROM purchase_items WHERE menu_item_id IS NULL`
  );
  if (unlinked.n > 0) {
    add({
      key: 'unlinked_receipt_lines', severity: 'warning',
      title: `${unlinked.n} receipt lines aren't linked to an item`,
      detail: 'Their cost never reaches profit or reimbursement. Edit the receipt and pick the item.',
      amount: unlinked.cost
    });
  }

  // 11. Stock counts vs lots
  const drift = await all(
    `SELECT m.name, COALESCE(m.quantity_on_hand, 0) as on_hand,
            COALESCE((SELECT SUM(quantity_remaining) FROM inventory_lots l WHERE l.menu_item_id = m.id), 0) as in_lots
     FROM menu_items m
     WHERE m.active = 1 AND COALESCE(m.track_inventory, 1) = 1 AND COALESCE(m.item_type, 'sellable') IN ('sellable', 'ingredient')
       AND ABS(COALESCE(m.quantity_on_hand, 0) - COALESCE((SELECT SUM(quantity_remaining) FROM inventory_lots l WHERE l.menu_item_id = m.id), 0)) >= 1`
  );
  if (drift.length) {
    add({
      key: 'stock_drift', severity: 'info',
      title: `${drift.length} items where the shelf count and the costed stock disagree`,
      detail: 'Recounts change the shelf count but not the receipt lots, so future sales may be costed from stock that is gone (or miss stock that exists). Missing receipts cause most of this.',
      items: drift.slice(0, 15).map((d) => `${d.name}: shelf ${d.on_hand}, lots ${d.in_lots}`)
    });
  }

  // 12. Costs nobody carries. Policy: programs pay for supplies (picked on the
  // receipt line) and the purchaser is owed for supplies and bulk ingredients.
  const unchargedSupplies = await all(
    `SELECT pi.item_name, COALESCE(pi.distributed_cost, pi.line_total, 0) as cost, p.purchase_date, p.vendor
     FROM purchase_items pi JOIN purchases p ON p.id = pi.purchase_id JOIN menu_items m ON m.id = pi.menu_item_id
     WHERE COALESCE(m.is_supply, 0) = 1 AND COALESCE(m.item_type, '') <> 'bulk_ingredient'
       AND NOT EXISTS (SELECT 1 FROM program_transactions pt WHERE pt.transaction_type = 'supply' AND pt.reference_id = pi.id)
     ORDER BY p.purchase_date`
  );
  if (unchargedSupplies.length) {
    const amt = unchargedSupplies.reduce((t, l) => t + l.cost, 0);
    add({
      key: 'supplies_not_charged', severity: 'warning',
      title: `${unchargedSupplies.length} supply lines (${money(amt)}) not charged to any program`,
      detail: 'Programs pay for supplies out of their profit. Edit each receipt and pick the program under the supply item; that also adds it to what the purchaser is owed.',
      amount: amt,
      items: unchargedSupplies.map((l) => `${l.purchase_date} ${l.vendor || ''}: ${l.item_name} ${money(l.cost)}`)
    });
  }
  const bulkGap = await all(
    `SELECT cs.name, cs.bulk_cogs,
            (SELECT COALESCE(SUM(amount), 0) FROM reimbursement_ledger rl WHERE rl.session_id = cs.id AND rl.entry_type = 'bulk_owed') as posted
     FROM concession_sessions cs WHERE cs.status = 'closed' AND ${live} AND COALESCE(cs.bulk_cogs, 0) > 0`
  );
  const bulkUnowed = bulkGap.filter((x) => Math.abs(x.bulk_cogs - x.posted) > 0.01);
  if (bulkUnowed.length) {
    add({
      key: 'bulk_not_owed', severity: 'warning',
      title: `${bulkUnowed.length} sessions whose bulk ingredient cost isn't owed to the purchaser`,
      detail: 'Bulk cost (cheese, jalapeños) lowers profit, so the purchaser should be owed the same amount.',
      amount: bulkUnowed.reduce((t, x) => t + x.bulk_cogs - x.posted, 0),
      items: bulkUnowed.map((x) => `${x.name}: cost ${money(x.bulk_cogs)}, owed ${money(x.posted)}`)
    });
  }

  // 13. Unsettled losses
  const losses = await get(`SELECT COUNT(*) as n, COALESCE(SUM(amount), 0) as amt FROM losses WHERE settled_to IS NULL`);
  if (losses.n > 0) {
    add({
      key: 'unsettled_losses', severity: 'warning',
      title: `${losses.n} losses not settled yet`,
      detail: 'The purchaser covers losses. Settle cash shortages to Reimbursement so they come off what the purchaser is owed. Missing or spoiled stock needs no deduction: the purchaser is only owed for what was used, so they already absorb it. Settle those to ASB to close them without a second charge.',
      amount: losses.amt
    });
  }

  // 14. Reimbursement position (same math as the Reimbursement screen)
  const rb = await reimbursementSummary();
  add({
    key: 'reimbursement_position', severity: rb.remaining < -0.01 || rb.extraCash < -0.01 ? 'warning' : 'info',
    title: rb.remaining < -0.01
      ? `Purchaser has been paid ${money(-rb.remaining)} more than they are owed`
      : `Purchaser is still owed ${money(rb.remaining)}`,
    detail: `Owed ${money(rb.grossOwed)} (goods ${money(rb.totalCogsOwed)} + bulk ${money(rb.bulkOwed)} + supplies ${money(rb.supplyOwed)} - losses ${money(rb.asbLosses)}) vs paid ${money(rb.totalReceived)} (Zelle ${money(rb.zelleReceived)}, CashApp ${money(rb.cashappReceived)}, cash ${money(rb.cashboxReimbursed)}). Extra cash (cash on hand - profit waiting - float): ${money(rb.extraCash)}.` +
      (rb.remaining < -0.01 ? ' Owed is too low while sales still have $0 cost or receipts are missing; fix those first.' : '') +
      (rb.extraCash < -0.01 ? ' Cash on hand is less than the profit waiting to be deposited plus the float: record past deposits and cash payments.' : ''),
    amount: rb.remaining
  });

  const order = { error: 0, warning: 1, info: 2 };
  findings.sort((a, b) => order[a.severity] - order[b.severity]);
  return {
    checkedAt: new Date().toISOString(),
    counts: {
      error: findings.filter((f) => f.severity === 'error').length,
      warning: findings.filter((f) => f.severity === 'warning').length,
      info: findings.filter((f) => f.severity === 'info').length
    },
    findings
  };
}

module.exports = { runBooksCheck };
