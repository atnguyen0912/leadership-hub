/**
 * Program money in one place.
 *
 * cashbox_programs.balance is the live figure. These sources move it:
 *   - session close          (+profit, concession_sessions.profit)
 *   - loss settled to program (-amount, losses.settled_to = 'program:<id>')
 *   - program_transactions   (deposits, withdrawals, profit distributions,
 *                             comp/discount charges)
 * history() lists all of them, plus an "unrecorded" line for any difference
 * between the balance and what the records explain - money that moved before
 * it was logged, or by hand - so nothing is silently missing.
 */
const { get, all } = require('../db-utils');

const round2 = (n) => Math.round((n || 0) * 100) / 100;

async function history(programId) {
  const program = await get('SELECT * FROM cashbox_programs WHERE id = ?', [programId]);
  if (!program) return null;

  const sessions = await all(
    `SELECT closed_at as created_at, id as session_id, name as session_name, COALESCE(profit, 0) as amount
     FROM concession_sessions
     WHERE program_id = ? AND status = 'closed' AND COALESCE(is_test, 0) = 0`,
    [programId]
  );
  const losses = await all(
    `SELECT settled_at as created_at, -amount as amount,
            'Loss settled: ' || COALESCE(description, loss_type) as session_name
     FROM losses WHERE settled_to = ?`,
    [`program:${programId}`]
  );
  const transactions = await all(
    `SELECT created_at, amount, transaction_type,
            CASE transaction_type
              WHEN 'deposit' THEN 'Deposit'
              WHEN 'withdraw' THEN 'Withdrawal'
              WHEN 'distribution_in' THEN 'Profit distributed in'
              WHEN 'distribution_out' THEN 'Profit distributed out'
              WHEN 'charge' THEN 'Comp/discount charged'
              WHEN 'charge_credit' THEN 'Comp/discount reimbursed'
              WHEN 'record_existing' THEN 'Existing balance recorded'
              WHEN 'supply' THEN 'Supplies'
              ELSE transaction_type END
            || CASE WHEN description IS NOT NULL AND description <> '' THEN ': ' || description ELSE '' END as session_name
     FROM program_transactions WHERE program_id = ?`,
    [programId]
  );

  const rows = [
    ...sessions,
    ...losses.map((r) => ({ ...r, session_id: null })),
    ...transactions.map((r) => ({ ...r, session_id: null }))
  ];
  const explained = round2(rows.reduce((t, r) => t + (r.amount || 0), 0));
  const balance = round2(program.balance);
  const unrecorded = round2(balance - explained);
  if (Math.abs(unrecorded) >= 0.01) {
    rows.push({
      created_at: null,
      session_id: null,
      session_name: 'Not explained by any record (opening balance or a change made by hand)',
      amount: unrecorded,
      unrecorded: true
    });
  }
  rows.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  return { program, balance, explained, unrecorded, history: rows };
}

module.exports = { history, round2 };
