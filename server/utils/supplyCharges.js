/**
 * Supplies (wipes, tongs, forks...) are never sold, so no session carries
 * their cost. Policy: the program picked on the receipt line pays for them
 * out of its profit, and the purchaser who bought them is owed that cost.
 *
 *   program balance  -cost   (program_transactions 'supply', reference_id = purchase_item id)
 *   purchaser owed   +cost   (reimbursement_ledger 'supply_owed', reference_id = purchase_item id)
 *
 * apply() is idempotent per receipt line; reverse() undoes a whole receipt's
 * charges (used before a receipt is edited or deleted).
 */
const { all, transaction } = require('../db-utils');

const SUPPLY_LINE = `COALESCE(m.is_supply, 0) = 1 AND COALESCE(m.item_type, '') <> 'bulk_ingredient'`;

async function apply(purchaseId) {
  const lines = await all(
    `SELECT pi.id, pi.item_name, COALESCE(pi.distributed_cost, pi.line_total, 0) as cost, pi.charge_program_id
     FROM purchase_items pi JOIN menu_items m ON m.id = pi.menu_item_id
     WHERE pi.purchase_id = ? AND pi.charge_program_id IS NOT NULL AND ${SUPPLY_LINE}
       AND NOT EXISTS (SELECT 1 FROM program_transactions pt WHERE pt.transaction_type = 'supply' AND pt.reference_id = pi.id)`,
    [purchaseId]
  );
  if (lines.length === 0) return 0;
  await transaction(async ({ run }) => {
    for (const l of lines) {
      await run('UPDATE cashbox_programs SET balance = COALESCE(balance, 0) - ? WHERE id = ?', [l.cost, l.charge_program_id]);
      await run(
        `INSERT INTO program_transactions (program_id, transaction_type, amount, reference_id, description)
         VALUES (?, 'supply', ?, ?, ?)`,
        [l.charge_program_id, -l.cost, l.id, l.item_name]
      );
      await run(
        `INSERT INTO reimbursement_ledger (entry_type, amount, reference_id, notes)
         VALUES ('supply_owed', ?, ?, ?)`,
        [l.cost, l.id, `Supplies: ${l.item_name}`]
      );
    }
  });
  return lines.length;
}

async function reverse(purchaseId) {
  const charges = await all(
    `SELECT pt.id, pt.program_id, pt.amount, pt.reference_id FROM program_transactions pt
     WHERE pt.transaction_type = 'supply'
       AND pt.reference_id IN (SELECT id FROM purchase_items WHERE purchase_id = ?)`,
    [purchaseId]
  );
  if (charges.length === 0) return 0;
  await transaction(async ({ run }) => {
    for (const c of charges) {
      await run('UPDATE cashbox_programs SET balance = COALESCE(balance, 0) - ? WHERE id = ?', [c.amount, c.program_id]);
      await run('DELETE FROM program_transactions WHERE id = ?', [c.id]);
      await run("DELETE FROM reimbursement_ledger WHERE entry_type = 'supply_owed' AND reference_id = ?", [c.reference_id]);
    }
  });
  return charges.length;
}

module.exports = { apply, reverse, SUPPLY_LINE };
