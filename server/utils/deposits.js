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
const schoolYear = require('./schoolYear');

const FLOAT = 200; // change kept in the box for the next session

const LIVE = "cs.status = 'closed' AND COALESCE(cs.is_test, 0) = 0";

// Deposits are tracked per school year (Aug 1 - Jul 31): only this year's
// sessions, splits, supply charges, losses and deposits count.
function yearStart(now = new Date()) {
  return schoolYear.rangeForLabel(schoolYear.currentLabel(now)).startDate;
}

async function undepositedByProgram(since = yearStart()) {
  const rows = await all(
    `SELECT p.id, p.name, COALESCE(p.active, 1) as active,
       (SELECT COALESCE(SUM(cs.profit), 0) FROM concession_sessions cs
         WHERE cs.program_id = p.id AND ${LIVE} AND date(cs.created_at) >= ?) as profit,
       (SELECT COALESCE(SUM(pt.amount), 0) FROM program_transactions pt
         LEFT JOIN concession_sessions ss ON ss.id = pt.session_id
         WHERE pt.program_id = p.id AND pt.transaction_type IN ('distribution_in', 'distribution_out', 'supply')
           AND date(COALESCE(ss.created_at, pt.created_at)) >= ?) as moved,
       (SELECT COALESCE(SUM(l.amount), 0) FROM losses l
         WHERE l.settled_to = 'program:' || p.id AND date(COALESCE(l.settled_at, l.created_at)) >= ?) as losses,
       (SELECT COALESCE(SUM(di.amount), 0) FROM deposit_items di JOIN deposits d ON d.id = di.deposit_id
         WHERE di.program_id = p.id AND d.deposit_date >= ?) as deposited,
       (SELECT MAX(d.deposit_date) FROM deposit_items di JOIN deposits d ON d.id = di.deposit_id WHERE di.program_id = p.id) as last_deposit
     FROM cashbox_programs p ORDER BY p.name`,
    [since, since, since, since]
  );
  // What makes up each program's balance, for checking it line by line
  const sessions = await all(
    `SELECT cs.id, cs.program_id, cs.name, date(cs.created_at) as held, cs.profit,
            COALESCE(cs.bulk_cogs, 0) as bulk,
            (SELECT COALESCE(SUM(COALESCE(o.final_total, o.subtotal)), 0) FROM orders o WHERE o.session_id = cs.id) as revenue,
            (SELECT COALESCE(SUM(COALESCE(o.cogs_total, 0)), 0) FROM orders o WHERE o.session_id = cs.id) as cogs
     FROM concession_sessions cs WHERE ${LIVE} AND date(cs.created_at) >= ? ORDER BY cs.created_at`,
    [since]
  );
  const moves = await all(
    `SELECT pt.program_id, pt.transaction_type as type, pt.amount, pt.description,
            date(COALESCE(ss.created_at, pt.created_at)) as day
     FROM program_transactions pt LEFT JOIN concession_sessions ss ON ss.id = pt.session_id
     WHERE pt.transaction_type IN ('distribution_in', 'distribution_out', 'supply')
       AND date(COALESCE(ss.created_at, pt.created_at)) >= ? ORDER BY day`,
    [since]
  );
  const MOVE_LABEL = { distribution_in: 'Profit split in', distribution_out: 'Profit split out', supply: 'Supplies' };

  return rows.map((r) => ({
    sessions: sessions.filter((x) => x.program_id === r.id).map((x) => ({
      id: x.id, name: x.name, date: x.held,
      revenue: round2(x.revenue), cost: round2(x.cogs + x.bulk), profit: round2(x.profit)
    })),
    adjustments: moves.filter((m) => m.program_id === r.id).map((m) => ({
      date: m.day, label: MOVE_LABEL[m.type], description: m.description, amount: round2(m.amount)
    })),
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
    schoolYear: schoolYear.currentLabel(),
    since: yearStart(),
    float: FLOAT,
    programs,
    toDeposit,
    payPurchaser,
    availableToDeposit: available,
    shortBy: round2(Math.max(0, toDeposit - Math.max(0, available)))
  };
}

module.exports = { FLOAT, yearStart, undepositedByProgram, cashOnHand, depositSummary };
