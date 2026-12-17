/**
 * What the purchaser is owed and has been paid (policy, Dec 2026):
 *   owed      = goods sold (cogs_owed) + bulk ingredients used (bulk_owed)
 *             + supplies charged to programs (supply_owed)
 *             - losses the purchaser eats (asb_loss, loss_offset stored negative)
 *   received  = Zelle and CashApp sales (they go straight to the purchaser)
 *             + cash paid from the cashbox (cashbox_reimbursement)
 *   extra cash = cash on hand - profit not yet deposited - float; the purchaser
 *                is paid from it.
 */
const { all } = require('../db-utils');
const { FLOAT, cashOnHand, undepositedByProgram } = require('./deposits');
const { round2: r2 } = require('./programLedger');

async function reimbursementSummary() {
  const rows = await all('SELECT entry_type, COALESCE(SUM(amount), 0) as total FROM reimbursement_ledger GROUP BY entry_type');
  const t = Object.fromEntries(rows.map((r) => [r.entry_type, r.total]));
  const totalCogsOwed = r2(t.cogs_owed || 0);
  const bulkOwed = r2(t.bulk_owed || 0);
  const supplyOwed = r2(t.supply_owed || 0);
  const asbLosses = r2((t.asb_loss || 0) - (t.loss_offset || 0)); // loss_offset is stored negative
  const grossOwed = r2(totalCogsOwed + bulkOwed + supplyOwed - asbLosses);
  const zelleReceived = r2(t.zelle_received || 0);
  const cashappReceived = r2(t.cashapp_received || 0);
  const cashboxReimbursed = r2(t.cashbox_reimbursement || 0);
  const totalReceived = r2(zelleReceived + cashappReceived + cashboxReimbursed);
  const remaining = r2(grossOwed - totalReceived);

  // Extra cash = cash on hand beyond the programs' undeposited profit and the float
  const cash = await cashOnHand();
  const undeposited = r2((await undepositedByProgram()).reduce((t, p) => t + Math.max(0, p.undeposited), 0));
  const cashboxTotal = cash.cashOnHand;
  const programBalances = undeposited;
  const extraCash = r2(cashboxTotal - programBalances - FLOAT);
  return {
    totalCogsOwed, bulkOwed, supplyOwed, asbLosses, grossOwed,
    zelleReceived, cashappReceived,
    cashappWithdrawn: r2(t.cashapp_withdrawal || 0), // money moved out of CashApp; no longer counted as reimbursement
    cashboxReimbursed, totalReceived, remaining,
    cashboxTotal, programBalances, float: FLOAT, extraCash,
    suggestedPayment: r2(Math.max(0, Math.min(remaining, extraCash)))
  };
}

module.exports = { reimbursementSummary };
