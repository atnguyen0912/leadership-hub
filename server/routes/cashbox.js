/**
 * Cashbox Routes
 * 
 * Handles all cashbox operations including:
 * - Main cashbox balance management
 * - Program management
 * - Concession session lifecycle
 * 
 * This file has been updated to use shared helper functions from utils/helpers.js
 * instead of defining them inline, making the code cleaner and more maintainable.
 */

const express = require('express');
const router = express.Router();
const { getDb } = require('../database');
const { run, get, all, transaction } = require('../db-utils');
const { requirePermission } = require('../middleware/auth');

// Import shared helper functions
const { calculateTotal, hasPermission, validateDenominations } = require('../utils/helpers');
const { RECOST_LEDGER_NOTE } = require('../utils/recost');
const programLedger = require('../utils/programLedger');
const { reimbursementSummary } = require('../utils/reimbursement');
const { depositSummary } = require('../utils/deposits');

// ==================== MAIN CASHBOX ====================

// GET /api/cashbox - Get current cashbox state (requires cashbox.view permission)
router.get('/', requirePermission('cashbox.view'), (req, res) => {
  const db = getDb();
  db.get('SELECT * FROM cashbox WHERE id = 1', [], (err, row) => {
    if (err) {
      return res.status(500).json({ error: 'Database error' });
    }
    if (!row) {
      return res.status(404).json({ error: 'Cashbox not found' });
    }
    // Use shared calculateTotal function
    const totalValue = calculateTotal(row);
    res.json({ ...row, totalValue });
  });
});

// POST /api/cashbox/update - Admin manually updates main cashbox (requires cashbox.manage)
router.post('/update', requirePermission('cashbox.manage'), (req, res) => {
  const {
    quarters = 0,
    bills_1 = 0,
    bills_5 = 0,
    bills_10 = 0,
    bills_20 = 0,
    bills_50 = 0,
    bills_100 = 0
  } = req.body;

  // Use shared validation function
  if (!validateDenominations({ quarters, bills_1, bills_5, bills_10, bills_20, bills_50, bills_100 })) {
    return res.status(400).json({ error: 'Denomination counts cannot be negative' });
  }

  const db = getDb();
  db.run(
    `UPDATE cashbox SET
     quarters = ?, bills_1 = ?, bills_5 = ?, bills_10 = ?, bills_20 = ?, bills_50 = ?, bills_100 = ?,
     updated_at = CURRENT_TIMESTAMP
     WHERE id = 1`,
    [quarters, bills_1, bills_5, bills_10, bills_20, bills_50, bills_100],
    function (err) {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }
      // Use shared calculateTotal function
      const totalValue = calculateTotal({ quarters, bills_1, bills_5, bills_10, bills_20, bills_50, bills_100 });
      res.json({ success: true, totalValue });
    }
  );
});

// ==================== PROGRAMS ====================

// GET /api/cashbox/programs - Get all programs
router.get('/programs', (req, res) => {
  const db = getDb();
  db.all('SELECT * FROM cashbox_programs WHERE active = 1 ORDER BY name', [], (err, rows) => {
    if (err) {
      return res.status(500).json({ error: 'Database error' });
    }
    res.json(rows);
  });
});

// POST /api/cashbox/programs - Create a new program (Admin)
router.post('/programs', (req, res) => {
  const { name } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Program name is required' });
  }

  const db = getDb();
  db.run(
    'INSERT INTO cashbox_programs (name) VALUES (?)',
    [name.trim()],
    function(err) {
      if (err) {
        if (err.message.includes('UNIQUE constraint failed')) {
          return res.status(400).json({ error: 'Program name already exists' });
        }
        return res.status(500).json({ error: 'Database error' });
      }
      res.json({ success: true, id: this.lastID });
    }
  );
});

// GET /api/cashbox/programs/earnings - Get all programs with earnings
// NOTE: This route must come BEFORE /programs/:id to avoid matching 'earnings' as an id
// total_earnings is the live balance (program_earnings stopped being written in Jan 2026)
router.get('/programs/earnings', async (req, res) => {
  try {
    const rows = await all(
      `SELECT p.*, COALESCE(p.balance, 0) as total_earnings
       FROM cashbox_programs p WHERE p.active = 1 ORDER BY p.name`
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/cashbox/programs/:id - Program with its money history
router.get('/programs/:id', async (req, res) => {
  try {
    const h = await programLedger.history(req.params.id);
    if (!h) return res.status(404).json({ error: 'Program not found' });
    res.json({ ...h.program, total_earnings: h.balance, unrecorded: h.unrecorded, earnings_history: h.history });
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/cashbox/programs/:id/earnings - same as above (used by the program log)
router.get('/programs/:id/earnings', async (req, res) => {
  try {
    const h = await programLedger.history(req.params.id);
    if (!h) return res.status(404).json({ error: 'Program not found' });
    res.json({ ...h.program, total_earnings: h.balance, unrecorded: h.unrecorded, earnings_history: h.history });
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

// PUT /api/cashbox/programs/:id - Rename a program
router.put('/programs/:id', async (req, res) => {
  const { name } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Program name is required' });
  try {
    const r = await run('UPDATE cashbox_programs SET name = ? WHERE id = ?', [name.trim(), req.params.id]);
    if (r.changes === 0) return res.status(404).json({ error: 'Program not found' });
    res.json({ success: true });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) return res.status(400).json({ error: 'Program name already exists' });
    res.status(500).json({ error: 'Database error' });
  }
});

// DELETE /api/cashbox/programs/:id - Deactivate a program (its money and history are kept)
router.delete('/programs/:id', async (req, res) => {
  try {
    const r = await run('UPDATE cashbox_programs SET active = 0 WHERE id = ?', [req.params.id]);
    if (r.changes === 0) return res.status(404).json({ error: 'Program not found' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

// POST /api/cashbox/programs/:id/transaction - Deposit to or withdraw from a program,
// or record_existing: document money already in the balance (e.g. an opening
// balance) without moving it. It can only explain what no record explains yet.
router.post('/programs/:id/transaction', async (req, res) => {
  const { type, amount, description } = req.body;
  if (!['withdraw', 'deposit', 'record_existing'].includes(type)) {
    return res.status(400).json({ error: 'Transaction type must be "withdraw", "deposit" or "record_existing"' });
  }
  const numAmount = Math.round(parseFloat(amount) * 100) / 100;
  if (!(numAmount > 0)) return res.status(400).json({ error: 'Amount must be a positive number' });
  if (type !== 'deposit' && !(description && String(description).trim())) {
    return res.status(400).json({ error: 'Say what this is for, so it can be traced later' });
  }

  try {
    const program = await get('SELECT * FROM cashbox_programs WHERE id = ?', [req.params.id]);
    if (!program) return res.status(404).json({ error: 'Program not found' });

    if (type === 'record_existing') {
      const h = await programLedger.history(program.id);
      if (numAmount > Math.abs(h.unrecorded) + 0.005) {
        return res.status(400).json({ error: `Only $${Math.abs(h.unrecorded).toFixed(2)} of this balance is unexplained` });
      }
      const signedExisting = h.unrecorded < 0 ? -numAmount : numAmount;
      await run(
        `INSERT INTO program_transactions (program_id, transaction_type, amount, description, created_by)
         VALUES (?, 'record_existing', ?, ?, ?)`,
        [program.id, signedExisting, String(description).trim(), req.user?.name || req.user?.studentId || null]
      );
      return res.json({ success: true, type, amount: numAmount, newTotal: programLedger.round2(program.balance), description });
    }

    const signed = type === 'withdraw' ? -numAmount : numAmount;
    if (type === 'withdraw' && (program.balance || 0) < numAmount) {
      return res.status(400).json({ error: `Insufficient funds. Available: $${(program.balance || 0).toFixed(2)}` });
    }
    await transaction(async ({ run: txRun }) => {
      await txRun('UPDATE cashbox_programs SET balance = COALESCE(balance, 0) + ? WHERE id = ?', [signed, program.id]);
      await txRun(
        `INSERT INTO program_transactions (program_id, transaction_type, amount, description, created_by)
         VALUES (?, ?, ?, ?, ?)`,
        [program.id, type, signed, description ? String(description).trim() : null, req.user?.name || req.user?.studentId || null]
      );
    });
    const after = await get('SELECT balance FROM cashbox_programs WHERE id = ?', [program.id]);
    res.json({ success: true, type, amount: numAmount, newTotal: programLedger.round2(after.balance), description: description || null });
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

// ==================== CONCESSION SESSIONS ====================

// GET /api/cashbox/sessions - List all sessions
router.get('/sessions', (req, res) => {
  const { status, programId, limit = 50, offset = 0 } = req.query;
  const db = getDb();

  // restated_cogs: cost added after close when $0 sales were re-costed
  let query = `
    SELECT cs.*, p.name as program_name,
      (SELECT COALESCE(SUM(rl.amount), 0) FROM reimbursement_ledger rl
       WHERE rl.session_id = cs.id AND rl.entry_type = 'cogs_owed' AND rl.notes = ?) as restated_cogs
    FROM concession_sessions cs
    LEFT JOIN cashbox_programs p ON cs.program_id = p.id
    WHERE 1=1
  `;
  const params = [RECOST_LEDGER_NOTE];

  if (status) {
    query += ' AND cs.status = ?';
    params.push(status);
  }
  if (programId) {
    query += ' AND cs.program_id = ?';
    params.push(programId);
  }

  query += ' ORDER BY cs.created_at DESC LIMIT ? OFFSET ?';
  params.push(parseInt(limit), parseInt(offset));

  db.all(query, params, (err, rows) => {
    if (err) {
      return res.status(500).json({ error: 'Database error' });
    }
    res.json(rows);
  });
});

// GET /api/cashbox/sessions/active - List active/created sessions (any authenticated user)
router.get('/sessions/active', (req, res) => {
  const db = getDb();
  db.all(
    `SELECT cs.*, p.name as program_name
     FROM concession_sessions cs
     LEFT JOIN cashbox_programs p ON cs.program_id = p.id
     WHERE cs.status IN ('created', 'active')
     ORDER BY cs.created_at DESC`,
    [],
    (err, rows) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }
      res.json(rows);
    }
  );
});

// GET /api/cashbox/sessions/:id - Get session details (requires sessions.run)
router.get('/sessions/:id', requirePermission('sessions.run'), (req, res) => {
  const { id } = req.params;
  const db = getDb();

  db.get(
    `SELECT cs.*, p.name as program_name
     FROM concession_sessions cs
     LEFT JOIN cashbox_programs p ON cs.program_id = p.id
     WHERE cs.id = ?`,
    [id],
    (err, row) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }
      if (!row) {
        return res.status(404).json({ error: 'Session not found' });
      }
      res.json(row);
    }
  );
});

// GET /api/cashbox/sessions/:id/close-preview - Get detailed breakdown for closing a session
router.get('/sessions/:id/close-preview', requirePermission('sessions.run'), async (req, res) => {
  try {
    const { id } = req.params;

    // 1. Fetch the session by ID and verify it's active
    const session = await get(
      `SELECT cs.*, p.name as program_name
       FROM concession_sessions cs
       LEFT JOIN cashbox_programs p ON cs.program_id = p.id
       WHERE cs.id = ?`,
      [id]
    );

    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }

    if (session.status !== 'active') {
      return res.status(400).json({ error: 'Session is not active' });
    }

    // 2. Calculate revenue breakdown by payment method
    const revenueBreakdown = await get(
      `SELECT
         COUNT(*) as order_count,
         COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN COALESCE(final_total, subtotal) ELSE 0 END), 0) as cash,
         COALESCE(SUM(CASE WHEN payment_method = 'cashapp' THEN COALESCE(final_total, subtotal) ELSE 0 END), 0) as cashapp,
         COALESCE(SUM(CASE WHEN payment_method = 'zelle' THEN COALESCE(final_total, subtotal) ELSE 0 END), 0) as zelle,
         COALESCE(SUM(COALESCE(final_total, subtotal)), 0) as total
       FROM orders
       WHERE session_id = ?`,
      [id]
    );

    // 3. Calculate COGS (Cost of Goods Sold)
    const cogsResult = await get(
      `SELECT COALESCE(SUM(COALESCE(cogs_total, 0)), 0) as total_cogs
       FROM orders
       WHERE session_id = ?`,
      [id]
    );

    const orderCogs = cogsResult.total_cogs || 0;

    // Bulk-ingredient cost booked at end-inventory. Mirrors POST /api/sessions/:id/close
    // so the preview shows the same profit the close will book.
    const bulkCogs = session.bulk_cogs || 0;
    const totalCogs = orderCogs + bulkCogs;

    // 4. Calculate profit
    const profit = revenueBreakdown.total - totalCogs;

    // 5. Calculate reimbursement details (order-level COGS only; see close handler)
    const totalOwed = orderCogs;

    // Get CashApp transactions for this session (auto-reimburse)
    const cashappReimbursement = await get(
      `SELECT COALESCE(SUM(amount), 0) as total
       FROM cashapp_transactions
       WHERE session_id = ? AND transaction_type = 'sale'`,
      [id]
    );

    // Get Zelle payments for this session (auto-reimburse)
    const zelleReimbursement = await get(
      `SELECT COALESCE(SUM(amount), 0) as total
       FROM zelle_payments
       WHERE session_id = ?`,
      [id]
    );

    const cashappAutoReimbursed = cashappReimbursement.total || 0;
    const zelleAutoReimbursed = zelleReimbursement.total || 0;
    const totalAutoReimbursed = cashappAutoReimbursed + zelleAutoReimbursed;
    const stillOwed = Math.max(0, totalOwed - totalAutoReimbursed);

    // 6. Get starting cash from session record
    const startingCash = {
      quarters: session.start_quarters || 0,
      bills_1: session.start_bills_1 || 0,
      bills_5: session.start_bills_5 || 0,
      bills_10: session.start_bills_10 || 0,
      bills_20: session.start_bills_20 || 0,
      bills_50: session.start_bills_50 || 0,
      bills_100: session.start_bills_100 || 0,
      total: session.start_total || 0
    };

    // Calculate expected cash in drawer
    const expectedCashInDrawer = startingCash.total + (revenueBreakdown.cash || 0);

    // Return the formatted response
    res.json({
      sessionId: session.id,
      sessionName: session.name,
      programName: session.program_name,
      revenue: {
        total: revenueBreakdown.total || 0,
        cash: revenueBreakdown.cash || 0,
        cashapp: revenueBreakdown.cashapp || 0,
        zelle: revenueBreakdown.zelle || 0,
        orderCount: revenueBreakdown.order_count || 0
      },
      costs: {
        orderCogs: orderCogs,
        bulkCogs: bulkCogs,
        bulkCogsSource: session.bulk_cogs_source || null,
        totalCogs: totalCogs
      },
      profit: profit,
      reimbursement: {
        totalOwed: totalOwed,
        autoReimbursed: {
          cashapp: cashappAutoReimbursed,
          zelle: zelleAutoReimbursed,
          total: totalAutoReimbursed
        },
        stillOwed: stillOwed
      },
      startingCash: startingCash,
      expectedCashInDrawer: expectedCashInDrawer
    });
  } catch (err) {
    console.error('Session close preview error:', err);
    res.status(500).json({ error: 'Database error: ' + err.message });
  }
});

// POST /api/cashbox/sessions - Create new session (requires sessions.create)
router.post('/sessions', requirePermission('sessions.create'), (req, res) => {
  const { name, programId, createdBy, isTest = false } = req.body;

  if (!name || !programId) {
    return res.status(400).json({ error: 'Session name and program are required' });
  }

  const db = getDb();
  db.run(
    'INSERT INTO concession_sessions (name, program_id, created_by, is_test) VALUES (?, ?, ?, ?)',
    [name, programId, createdBy || null, isTest ? 1 : 0],
    function(err) {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }
      res.json({ success: true, id: this.lastID, status: 'created' });
    }
  );
});

// POST /api/cashbox/sessions/:id/start - Start session with initial cash (requires sessions.start)
router.post('/sessions/:id/start', requirePermission('sessions.start'), async (req, res) => {
  try {
    const { id } = req.params;
    const {
      quarters = 0,
      bills_1 = 0,
      bills_5 = 0,
      bills_10 = 0,
      bills_20 = 0,
      bills_50 = 0,
      bills_100 = 0,
      startedBy
    } = req.body;

    // Use shared validation function
    if (!validateDenominations({ quarters, bills_1, bills_5, bills_10, bills_20, bills_50, bills_100 })) {
      return res.status(400).json({ error: 'Denomination counts cannot be negative' });
    }

    // Get the session
    const session = await get('SELECT * FROM concession_sessions WHERE id = ?', [id]);
    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }
    if (session.status !== 'created') {
      return res.status(400).json({ error: 'Session has already been started or closed' });
    }

    // Use shared calculateTotal function
    const startTotal = calculateTotal({ quarters, bills_1, bills_5, bills_10, bills_20, bills_50, bills_100 });

    // For test sessions, skip cashbox deduction
    if (session.is_test) {
      await run(
        `UPDATE concession_sessions SET
         status = 'active',
         start_quarters = ?,
         start_bills_1 = ?,
         start_bills_5 = ?,
         start_bills_10 = ?,
         start_bills_20 = ?,
         start_bills_50 = ?,
         start_bills_100 = ?,
         start_total = ?,
         started_by = ?,
         started_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [quarters, bills_1, bills_5, bills_10, bills_20, bills_50, bills_100, startTotal, startedBy || null, id]
      );
      return res.json({ success: true, status: 'active', startTotal, isTest: true });
    }

    // Update session with starting cash (no main cashbox deduction)
    await run(
      `UPDATE concession_sessions SET
       status = 'active',
       start_quarters = ?,
       start_bills_1 = ?,
       start_bills_5 = ?,
       start_bills_10 = ?,
       start_bills_20 = ?,
       start_bills_50 = ?,
       start_bills_100 = ?,
       start_total = ?,
       started_by = ?,
       started_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [quarters, bills_1, bills_5, bills_10, bills_20, bills_50, bills_100, startTotal, startedBy || null, id]
    );

    res.json({ success: true, status: 'active', startTotal });
  } catch (err) {
    console.error('Session start error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// NOTE: the legacy cash-delta close (profit = endTotal - start_total) lived here.
// Session close is now owned by POST /api/sessions/:id/close, which books
// profit as revenue - COGS and reconciles the drawer count separately.

// POST /api/cashbox/sessions/:id/cancel - Cancel session (Admin)
router.post('/sessions/:id/cancel', (req, res) => {
  const { id } = req.params;
  const db = getDb();

  db.get('SELECT * FROM concession_sessions WHERE id = ?', [id], (err, session) => {
    if (err) {
      return res.status(500).json({ error: 'Database error' });
    }
    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }
    if (session.status === 'closed' || session.status === 'cancelled') {
      return res.status(400).json({ error: 'Session is already closed or cancelled' });
    }

    // Cancel the session (no main cashbox interaction)
    db.run(
      "UPDATE concession_sessions SET status = 'cancelled' WHERE id = ?",
      [id],
      (err) => {
        if (err) {
          return res.status(500).json({ error: 'Database error' });
        }
        res.json({ success: true, status: 'cancelled' });
      }
    );
  });
});

// POST /api/cashbox/sessions/:id/end-practice - End and cleanup practice session
router.post('/sessions/:id/end-practice', (req, res) => {
  const { id } = req.params;
  const db = getDb();

  db.get('SELECT * FROM concession_sessions WHERE id = ?', [id], (err, session) => {
    if (err) {
      return res.status(500).json({ error: 'Database error' });
    }
    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }
    if (!session.is_test) {
      return res.status(400).json({ error: 'This endpoint is only for practice sessions' });
    }
    if (session.status === 'closed' || session.status === 'cancelled') {
      return res.status(400).json({ error: 'Session is already closed or cancelled' });
    }

    // Get all orders for this session
    db.all('SELECT id FROM orders WHERE session_id = ?', [id], (err, orders) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }

      const orderIds = orders.map(o => o.id);

      // Delete order_items for all orders
      if (orderIds.length > 0) {
        const placeholders = orderIds.map(() => '?').join(',');
        db.run(
          `DELETE FROM order_items WHERE order_id IN (${placeholders})`,
          orderIds,
          (err) => {
            if (err) console.error('Error deleting order items:', err);
          }
        );
      }

      // Delete all orders
      db.run('DELETE FROM orders WHERE session_id = ?', [id], (err) => {
        if (err) console.error('Error deleting orders:', err);

        // Delete the session
        db.run('DELETE FROM concession_sessions WHERE id = ?', [id], (err) => {
          if (err) {
            return res.status(500).json({ error: 'Database error deleting session' });
          }
          res.json({
            success: true,
            message: 'Practice session ended and all data cleared',
            ordersDeleted: orderIds.length
          });
        });
      });
    });
  });
});

// ==================== PROFIT DISTRIBUTION ====================
// Session close credits the whole profit to the session's program. Distributing
// moves part of it from that program to others; it never creates money.

router.get('/sessions/:id/distributions', async (req, res) => {
  try {
    res.json(await all(
      `SELECT pd.*, p.name as program_name FROM profit_distributions pd
       JOIN cashbox_programs p ON pd.program_id = p.id
       WHERE pd.session_id = ? ORDER BY pd.created_at DESC`,
      [req.params.id]
    ));
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

router.post('/sessions/:id/distribute', async (req, res) => {
  const { distributions, distributedBy } = req.body;
  const parts = (Array.isArray(distributions) ? distributions : [])
    .map((d) => ({ programId: parseInt(d.programId), amount: Math.round(parseFloat(d.amount) * 100) / 100 }))
    .filter((d) => d.programId && d.amount > 0);
  if (parts.length === 0) return res.status(400).json({ error: 'Distributions are required' });

  try {
    const session = await get('SELECT * FROM concession_sessions WHERE id = ?', [req.params.id]);
    if (!session) return res.status(404).json({ error: 'Session not found' });
    if (session.status !== 'closed') return res.status(400).json({ error: 'Session must be closed before distributing profit' });
    const existing = await get('SELECT COUNT(*) as n FROM profit_distributions WHERE session_id = ?', [session.id]);
    if (existing.n > 0) return res.status(400).json({ error: 'Profit has already been distributed for this session' });

    const total = Math.round(parts.reduce((t, d) => t + d.amount, 0) * 100) / 100;
    if (total > (session.profit || 0) + 0.005) {
      return res.status(400).json({ error: `Cannot distribute $${total.toFixed(2)}: session profit is $${(session.profit || 0).toFixed(2)}` });
    }
    for (const d of parts) {
      if (!(await get('SELECT id FROM cashbox_programs WHERE id = ?', [d.programId]))) {
        return res.status(400).json({ error: `Program ${d.programId} not found` });
      }
    }

    const by = distributedBy || req.user?.name || '';
    await transaction(async ({ run: txRun }) => {
      for (const d of parts) {
        await txRun(
          'INSERT INTO profit_distributions (session_id, program_id, amount, distributed_by) VALUES (?, ?, ?, ?)',
          [session.id, d.programId, d.amount, by]
        );
        if (d.programId === session.program_id) continue; // stays where it already is
        await txRun('UPDATE cashbox_programs SET balance = COALESCE(balance, 0) - ? WHERE id = ?', [d.amount, session.program_id]);
        await txRun('UPDATE cashbox_programs SET balance = COALESCE(balance, 0) + ? WHERE id = ?', [d.amount, d.programId]);
        await txRun(
          `INSERT INTO program_transactions (program_id, transaction_type, amount, session_id, description, created_by)
           VALUES (?, 'distribution_out', ?, ?, ?, ?), (?, 'distribution_in', ?, ?, ?, ?)`,
          [session.program_id, -d.amount, session.id, session.name, by,
           d.programId, d.amount, session.id, session.name, by]
        );
      }
    });
    res.json({ success: true, distributions: parts });
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

router.delete('/sessions/:id/distributions', async (req, res) => {
  try {
    const session = await get('SELECT * FROM concession_sessions WHERE id = ?', [req.params.id]);
    if (!session) return res.status(404).json({ error: 'Session not found' });
    const rows = await all('SELECT * FROM profit_distributions WHERE session_id = ?', [session.id]);
    await transaction(async ({ run: txRun }) => {
      for (const d of rows) {
        if (d.program_id === session.program_id) continue;
        await txRun('UPDATE cashbox_programs SET balance = COALESCE(balance, 0) + ? WHERE id = ?', [d.amount, session.program_id]);
        await txRun('UPDATE cashbox_programs SET balance = COALESCE(balance, 0) - ? WHERE id = ?', [d.amount, d.program_id]);
      }
      await txRun(
        "DELETE FROM program_transactions WHERE session_id = ? AND transaction_type IN ('distribution_in', 'distribution_out')",
        [session.id]
      );
      await txRun('DELETE FROM profit_distributions WHERE session_id = ?', [session.id]);
    });
    res.json({ success: true, deleted: rows.length });
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

// ==================== PROGRAM CHARGES ====================
// Comps/discounts an operator charged to another program at the register.

router.get('/program-charges', async (req, res) => {
  const { programId, limit = 100 } = req.query;
  try {
    const params = [];
    let where = '';
    if (programId) { where = 'WHERE pc.from_program_id = ?'; params.push(String(programId)); }
    params.push(parseInt(limit) || 100);
    res.json(await all(
      `SELECT pc.*, p.name as program_name, s.name as session_name
       FROM program_charges pc
       LEFT JOIN cashbox_programs p ON CAST(pc.from_program_id AS INTEGER) = p.id
       LEFT JOIN concession_sessions s ON pc.session_id = s.id
       ${where} ORDER BY pc.created_at DESC LIMIT ?`,
      params
    ));
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

router.get('/program-charges/summary', async (req, res) => {
  try {
    res.json(await all(
      `SELECT p.id as program_id, p.name as program_name, COUNT(pc.id) as charge_count,
              COALESCE(SUM(pc.amount), 0) as total_charged,
              COALESCE(SUM(CASE WHEN pc.charge_type = 'comp' THEN pc.amount ELSE 0 END), 0) as total_comps,
              COALESCE(SUM(CASE WHEN pc.charge_type = 'discount' THEN pc.amount ELSE 0 END), 0) as total_discounts
       FROM cashbox_programs p
       LEFT JOIN program_charges pc ON CAST(pc.from_program_id AS INTEGER) = p.id
       GROUP BY p.id ORDER BY total_charged DESC`
    ));
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

// ==================== REIMBURSEMENT ====================
// Policy (Dec 2026): the purchaser fronts the money for stock and supplies.
//   owed      = cost of goods sold (cogs_owed) + bulk ingredients used (bulk_owed)
//             + supplies charged to programs (supply_owed)
//             - losses the purchaser eats (asb_loss, loss_offset)
//   received  = Zelle and CashApp sales (they go straight to the purchaser)
//             + cash paid from the cashbox (cashbox_reimbursement)
// Profit stays with the programs; the purchaser's remainder is paid from cash
// beyond what the programs hold ("extra cash").

router.get('/reimbursement', async (req, res) => {
  try {
    res.json(await reimbursementSummary());
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

router.get('/reimbursement/ledger', async (req, res) => {
  try {
    res.json(await all(
      `SELECT rl.*, s.name as session_name FROM reimbursement_ledger rl
       LEFT JOIN concession_sessions s ON rl.session_id = s.id
       ORDER BY rl.created_at DESC, rl.id DESC LIMIT ?`,
      [parseInt(req.query.limit) || 100]
    ));
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

// Record money paid back to the purchaser (or a manual correction to what is owed)
router.post('/reimbursement/record', async (req, res) => {
  const { entryType, amount, sessionId, referenceId, notes } = req.body;
  const validTypes = ['cogs_owed', 'asb_loss', 'zelle_received', 'cashapp_received', 'cashbox_reimbursement'];
  if (!validTypes.includes(entryType)) return res.status(400).json({ error: 'Invalid entry type' });
  const num = Math.round(parseFloat(amount) * 100) / 100;
  if (!(num > 0)) return res.status(400).json({ error: 'Amount must be positive' });
  if (!(notes && String(notes).trim())) return res.status(400).json({ error: 'Add a note saying what this is, so it can be traced later' });
  try {
    const r = await run(
      `INSERT INTO reimbursement_ledger (entry_type, amount, session_id, reference_id, notes) VALUES (?, ?, ?, ?, ?)`,
      [entryType, num, sessionId || null, referenceId || null, String(notes).trim()]
    );
    res.json({ success: true, id: r.lastID });
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

// Pay the purchaser in cash from the box. Cash on hand goes down with it.
router.post('/reimbursement/pay-cash', requirePermission('cashbox.manage'), async (req, res) => {
  const amount = programLedger.round2(parseFloat(req.body.amount));
  const notes = String(req.body.notes || '').trim();
  if (!(amount > 0)) return res.status(400).json({ error: 'Enter the amount paid' });
  if (!notes) return res.status(400).json({ error: 'Add a note saying who was paid, so it can be traced later' });
  try {
    const summary = await reimbursementSummary();
    if (!req.body.confirmed) {
      if (amount > summary.remaining + 0.005) {
        return res.status(400).json({ error: `That is more than the $${summary.remaining.toFixed(2)} still owed`, needsConfirm: true });
      }
      if (amount > summary.extraCash + 0.005) {
        return res.status(400).json({ error: `That would dip into profit waiting to be deposited or the $${summary.float} float (extra cash is $${summary.extraCash.toFixed(2)})`, needsConfirm: true });
      }
    }
    await run(`INSERT INTO reimbursement_ledger (entry_type, amount, notes) VALUES ('cashbox_reimbursement', ?, ?)`, [amount, notes]);
    res.json({ success: true, amount, summary: await reimbursementSummary() });
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

// ==================== DEPOSITS ====================
// Session profit waits in the box until deposited (utils/deposits.js).

router.get('/deposits/summary', async (req, res) => {
  try {
    const rb = await reimbursementSummary();
    res.json(await depositSummary(rb.remaining));
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

router.get('/deposits', async (req, res) => {
  try {
    const deposits = await all('SELECT * FROM deposits ORDER BY deposit_date DESC, id DESC LIMIT 100');
    const items = await all(
      `SELECT di.deposit_id, di.program_id, p.name as program_name, di.amount
       FROM deposit_items di LEFT JOIN cashbox_programs p ON p.id = di.program_id`
    );
    res.json(deposits.map((d) => ({ ...d, items: items.filter((i) => i.deposit_id === d.id) })));
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

router.post('/deposits', requirePermission('cashbox.manage'), async (req, res) => {
  const { depositDate, notes } = req.body;
  const items = (req.body.items || [])
    .map((i) => ({ programId: parseInt(i.programId, 10), amount: programLedger.round2(parseFloat(i.amount)) }))
    .filter((i) => i.programId && i.amount);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(depositDate || ''))) return res.status(400).json({ error: 'Pick the date of the deposit' });
  if (depositDate > new Date().toISOString().slice(0, 10)) return res.status(400).json({ error: "The deposit date can't be in the future" });
  if (items.length === 0) return res.status(400).json({ error: 'Enter an amount for at least one program' });
  if (items.some((i) => i.amount < 0)) return res.status(400).json({ error: 'Amounts must be positive' });
  const total = programLedger.round2(items.reduce((t, i) => t + i.amount, 0));
  try {
    const known = await all('SELECT id FROM cashbox_programs');
    if (items.some((i) => !known.some((k) => k.id === i.programId))) return res.status(400).json({ error: 'Unknown program' });
    if (!req.body.confirmed) {
      const summary = await depositSummary();
      const over = items
        .map((i) => ({ ...i, waiting: (summary.programs.find((p) => p.programId === i.programId) || {}).undeposited || 0 }))
        .filter((i) => i.amount > i.waiting + 0.005);
      if (over.length) {
        const names = await all('SELECT id, name FROM cashbox_programs');
        const nm = (id) => (names.find((n) => n.id === id) || {}).name;
        return res.status(400).json({
          needsConfirm: true,
          error: `More than the profit waiting for ${over.map((o) => `${nm(o.programId)} ($${o.waiting.toFixed(2)})`).join(', ')}`
        });
      }
    }
    let depositId;
    await transaction(async ({ run: txRun }) => {
      const r = await txRun(
        'INSERT INTO deposits (deposit_date, total, notes, created_by) VALUES (?, ?, ?, ?)',
        [depositDate, total, notes ? String(notes).trim() : null, req.user?.name || '']
      );
      depositId = r.lastID;
      for (const i of items) {
        await txRun('INSERT INTO deposit_items (deposit_id, program_id, amount) VALUES (?, ?, ?)', [depositId, i.programId, i.amount]);
      }
    });
    res.json({ success: true, id: depositId, total });
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

router.delete('/deposits/:id', requirePermission('cashbox.manage'), async (req, res) => {
  try {
    await transaction(async ({ run: txRun }) => {
      await txRun('DELETE FROM deposit_items WHERE deposit_id = ?', [req.params.id]);
      const r = await txRun('DELETE FROM deposits WHERE id = ?', [req.params.id]);
      if (r.changes === 0) throw Object.assign(new Error('not found'), { status: 404 });
    });
    res.json({ success: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.status ? 'Deposit not found' : 'Database error' });
  }
});

module.exports = router;
