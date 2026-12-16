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

  // 12. Costs no figure carries
  const supplies = await get(
    `SELECT COALESCE(SUM(pi.distributed_cost), 0) as cost FROM purchase_items pi
     JOIN menu_items m ON m.id = pi.menu_item_id WHERE COALESCE(m.is_supply, 0) = 1 AND COALESCE(m.item_type, '') <> 'bulk_ingredient'`
  );
  if (supplies.cost > 0) {
    add({
      key: 'supplies_not_expensed', severity: 'info',
      title: `${money(supplies.cost)} of supplies (wipes, tongs, forks...) never reach profit or reimbursement`,
      detail: 'They are never sold, so no session carries their cost and the purchaser is never owed for them. Decide: charge them to a program, or reimburse them from receipts.',
      amount: supplies.cost
    });
  }
  const bulkCost = await get(
    `SELECT COALESCE(SUM(COALESCE(bulk_cogs, 0)), 0) as cost FROM concession_sessions cs WHERE cs.status = 'closed' AND ${live}`
  );
  if (bulkCost.cost > 0) {
    add({
      key: 'bulk_not_reimbursed', severity: 'info',
      title: `${money(bulkCost.cost)} of bulk ingredient cost reduces profit but is never owed back`,
      detail: 'Session close leaves bulk cost out of "owed back". If someone paid for those containers, they are not being reimbursed for them.',
      amount: bulkCost.cost
    });
  }

  // 13. Unsettled losses
  const losses = await get(`SELECT COUNT(*) as n, COALESCE(SUM(amount), 0) as amt FROM losses WHERE settled_to IS NULL`);
  if (losses.n > 0) {
    add({
      key: 'unsettled_losses', severity: 'warning',
      title: `${losses.n} losses not settled yet`,
      detail: 'Until settled, no program, ASB or purchaser carries them.',
      amount: losses.amt
    });
  }

  // 14. Reimbursement position
  const led = Object.fromEntries((await all('SELECT entry_type, COALESCE(SUM(amount), 0) as t FROM reimbursement_ledger GROUP BY entry_type')).map((r) => [r.entry_type, r.t]));
  const owed = r2((led.cogs_owed || 0) - (led.asb_loss || 0) + (led.loss_offset || 0));
  const received = r2((led.zelle_received || 0) + (led.cashapp_withdrawal || 0) + (led.cashbox_reimbursement || 0));
  add({
    key: 'reimbursement_position', severity: received > owed + 0.01 ? 'warning' : 'info',
    title: received > owed + 0.01
      ? `Purchaser has received ${money(received - owed)} more than they are owed`
      : `Purchaser is still owed ${money(owed - received)}`,
    detail: `Owed ${money(owed)} (cost of goods sold, less losses they absorbed) vs received ${money(received)} (Zelle ${money(led.zelle_received)}, CashApp ${money(led.cashapp_withdrawal)}, cashbox ${money(led.cashbox_reimbursement)}). "Owed" counts only goods that were sold, so missing receipts, $0-cost sales, bulk and supplies all make it too low.`,
    amount: owed - received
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
