/**
 * Deposits: sessions earn profit for programs; the cash waits in the box
 * until it is deposited, usually after several sessions.
 *
 * Not yet deposited, per program =
 *     profit of its closed sessions
 *   + profit distributed in - distributed out
 *   - losses settled to it
 *   + supply charges (stored negative: that cash goes to the purchaser)
 *   - deposits recorded for it
 * Manual deposits/withdrawals and "record existing" entries are about the
 * program's school account, not cash in the box, so they don't count here.
 *
 * Cash on hand = cash counted at the close of the latest session (by when it
 * was held, not when it was closed - some are closed days later), minus deposits and
 * cash paid to the purchaser since then. The next session's starting count
 * checks it.
 */
const { get, all } = require('../db-utils');
const { round2 } = require('./programLedger');

const FLOAT = 200; // change kept in the box for the next session

const LIVE = "cs.status = 'closed' AND COALESCE(cs.is_test, 0) = 0";

async function undepositedByProgram() {
  const rows = await all(
    `SELECT p.id, p.name, COALESCE(p.active, 1) as active,
       (SELECT COALESCE(SUM(cs.profit), 0) FROM concession_sessions cs WHERE cs.program_id = p.id AND ${LIVE}) as profit,
       (SELECT COALESCE(SUM(pt.amount), 0) FROM program_transactions pt
         WHERE pt.program_id = p.id AND pt.transaction_type IN ('distribution_in', 'distribution_out', 'supply')) as moved,
       (SELECT COALESCE(SUM(l.amount), 0) FROM losses l WHERE l.settled_to = 'program:' || p.id) as losses,
       (SELECT COALESCE(SUM(di.amount), 0) FROM deposit_items di WHERE di.program_id = p.id) as deposited,
       (SELECT MAX(d.deposit_date) FROM deposit_items di JOIN deposits d ON d.id = di.deposit_id WHERE di.program_id = p.id) as last_deposit
     FROM cashbox_programs p ORDER BY p.name`
  );
  return rows.map((r) => ({
    programId: r.id,
    name: r.name,
    active: r.active,
    earned: round2(r.profit + r.moved - r.losses),
    deposited: round2(r.deposited),
    undeposited: round2(r.profit + r.moved - r.losses - r.deposited),
    lastDeposit: r.last_deposit
  }));
}

async function cashOnHand() {
  const last = await get(
    `SELECT cs.id, cs.name, cs.end_total, cs.closed_at FROM concession_sessions cs
     WHERE ${LIVE} AND cs.end_total IS NOT NULL ORDER BY cs.created_at DESC, cs.id DESC LIMIT 1`
  );
  if (!last) return { cashOnHand: 0, lastCount: null };
  const out = await get(
    `SELECT
       (SELECT COALESCE(SUM(total), 0) FROM deposits WHERE deposit_date >= date(?)) as deposited,
       (SELECT COALESCE(SUM(amount), 0) FROM reimbursement_ledger
         WHERE entry_type = 'cashbox_reimbursement' AND created_at > ?) as paid`,
    [last.closed_at, last.closed_at]
  );
  return {
    cashOnHand: round2(last.end_total - out.deposited - out.paid),
    lastCount: { sessionId: last.id, sessionName: last.name, amount: last.end_total, at: last.closed_at },
    depositedSince: round2(out.deposited),
    paidSince: round2(out.paid)
  };
}

async function depositSummary(purchaserStillOwed = 0) {
  const programs = await undepositedByProgram();
  const cash = await cashOnHand();
  const toDeposit = round2(programs.reduce((t, p) => t + Math.max(0, p.undeposited), 0));
  const payPurchaser = round2(Math.max(0, purchaserStillOwed));
  const available = round2(cash.cashOnHand - FLOAT - payPurchaser);
  return {
    ...cash,
    float: FLOAT,
    programs,
    toDeposit,
    payPurchaser,
    availableToDeposit: available,
    shortBy: round2(Math.max(0, toDeposit - Math.max(0, available)))
  };
}

module.exports = { FLOAT, undepositedByProgram, cashOnHand, depositSummary };
