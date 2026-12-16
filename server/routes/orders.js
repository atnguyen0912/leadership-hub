const express = require('express');
const router = express.Router();
const { run, get, all, transaction } = require('../db-utils');

// menu_item_components exists in two shapes in the wild:
// (menu_item_id, quantity) and (composite_item_id, quantity_required).
// Detect once and alias to the names the callers below expect.
// reports.js carries the same detection - keep them in sync.
let componentColumns = null;
async function getComponentColumns() {
  if (componentColumns) return componentColumns;
  const cols = await all('PRAGMA table_info(menu_item_components)');
  const names = (cols || []).map(c => c.name);
  componentColumns = {
    parent: names.includes('menu_item_id') ? 'menu_item_id' : 'composite_item_id',
    quantity: names.includes('quantity') ? 'quantity' : 'quantity_required'
  };
  return componentColumns;
}

// Helper function to get components for a composite item
// Returns components with is_bulk flag to differentiate precise vs bulk ingredients
async function getComponents(menuItemId) {
  const cols = await getComponentColumns();
  return await all(
    `SELECT mc.*, mc.${cols.quantity} as quantity, mi.name as component_name, mi.item_type as component_item_type
     FROM menu_item_components mc
     JOIN menu_items mi ON mc.component_item_id = mi.id
     WHERE mc.${cols.parent} = ?`,
    [menuItemId]
  );
}

// Helper function to get item type info
async function getItemTypeInfo(menuItemId) {
  const row = await get('SELECT item_type, is_composite FROM menu_items WHERE id = ?', [menuItemId]);
  return row || { item_type: 'sellable', is_composite: 0 };
}

// Cost basis for units no lot can price: the most recent lot that carried a
// real price (its receipt line cost / quantity bought), even if that lot is
// used up. Falls back to menu_items.unit_cost, then 0.
async function getLastPricedUnitCost(menuItemId) {
  const lot = await get(
    `SELECT unit_cost, is_reimbursable FROM inventory_lots
     WHERE menu_item_id = ? AND unit_cost > 0
     ORDER BY purchase_date DESC, id DESC
     LIMIT 1`,
    [menuItemId]
  );
  if (lot) return { unitCost: lot.unit_cost, isReimbursable: lot.is_reimbursable ? 1 : 0 };

  const item = await get('SELECT unit_cost FROM menu_items WHERE id = ?', [menuItemId]);
  if (item && item.unit_cost > 0) return { unitCost: item.unit_cost, isReimbursable: 1 };

  return { unitCost: 0, isReimbursable: 0 };
}

// Helper function to deduct from FIFO lots
async function deductFromLots(menuItemId, quantity) {
  const lots = await all(
    `SELECT * FROM inventory_lots
     WHERE menu_item_id = ? AND quantity_remaining > 0
     ORDER BY purchase_date ASC, id ASC`,
    [menuItemId]
  );

  let remaining = quantity;
  let totalCost = 0;
  let reimbursableCost = 0;
  let nonReimbursableCost = 0;

  let lastPriced = null;
  const lastPricedCost = async () => {
    if (!lastPriced) lastPriced = await getLastPricedUnitCost(menuItemId);
    return lastPriced;
  };
  const addCost = (cost, isReimbursable) => {
    totalCost += cost;
    if (isReimbursable) {
      reimbursableCost += cost;
    } else {
      nonReimbursableCost += cost;
    }
  };

  for (const lot of lots) {
    if (remaining <= 0) break;

    const deductAmount = Math.min(remaining, lot.quantity_remaining);
    if (lot.unit_cost > 0) {
      addCost(deductAmount * lot.unit_cost, lot.is_reimbursable);
    } else {
      // Unpriced lot - cost it at the last priced lot instead of $0
      const fallback = await lastPricedCost();
      addCost(deductAmount * fallback.unitCost, fallback.isReimbursable);
    }

    await run(
      'UPDATE inventory_lots SET quantity_remaining = ? WHERE id = ?',
      [lot.quantity_remaining - deductAmount, lot.id]
    );

    remaining -= deductAmount;
  }

  // Units sold beyond what the lots hold (stock never entered, miscounts)
  // used to cost $0. Cost them at the last priced lot.
  const unlottedQuantity = remaining;
  if (unlottedQuantity > 0) {
    const fallback = await lastPricedCost();
    addCost(unlottedQuantity * fallback.unitCost, fallback.isReimbursable);
  }

  return {
    totalCost,
    reimbursableCost,
    nonReimbursableCost,
    quantityDeducted: quantity - remaining,
    unlottedQuantity
  };
}

// Helper to process a single inventory item
async function processInventoryItem(itemId, quantity, isComponent, sessionId) {
  // Deduct from inventory
  await run(
    'UPDATE menu_items SET quantity_on_hand = quantity_on_hand - ? WHERE id = ?',
    [quantity, itemId]
  );

  // Deduct from FIFO lots and get COGS
  const costInfo = await deductFromLots(itemId, quantity);

  // Create inventory transaction with session reference
  const notes = isComponent ? 'Order sale (component)' : 'Order sale';
  await run(
    `INSERT INTO inventory_transactions (menu_item_id, transaction_type, quantity_change, unit_cost_at_time, is_reimbursable, notes, created_by, session_id)
     VALUES (?, 'sale', ?, ?, ?, ?, ?, ?)`,
    [itemId, -quantity, costInfo.totalCost / quantity || 0, 1, notes, '', sessionId || null]
  );

  return costInfo;
}

// POST /api/orders - Create a completed order
router.post('/', async (req, res) => {
  try {
    const { sessionId, items, amountTendered, paymentMethod = 'cash', discountAmount = 0, discountChargedTo, discountReason, isComp = false } = req.body;

    if (!sessionId) {
      return res.status(400).json({ error: 'Session ID is required' });
    }
    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Order items are required' });
    }

    // Verify session exists and is active
    const session = await get(
      'SELECT * FROM concession_sessions WHERE id = ? AND status = ?',
      [sessionId, 'active']
    );

    if (!session) {
      return res.status(400).json({ error: 'Session not found or not active' });
    }

    const isTestSession = session.is_test === 1;

    // Calculate subtotal
    let subtotal = 0;
    items.forEach(item => {
      subtotal += item.unitPrice * item.quantity;
    });

    // Apply discount
    const discount = parseFloat(discountAmount) || 0;
    const finalTotal = Math.max(0, subtotal - discount);

    // For cash payments, calculate change
    let changeGiven = 0;
    if (paymentMethod === 'cash') {
      if (amountTendered === undefined || amountTendered === null) {
        return res.status(400).json({ error: 'Amount tendered is required for cash payments' });
      }
      changeGiven = amountTendered - finalTotal;
      if (changeGiven < 0) {
        return res.status(400).json({ error: 'Amount tendered is less than total' });
      }
    }

    // Resolve item types up front - reads only, no writes.
    // This validation used to run inside the deduction loop, so rejecting item 2
    // left item 1's inventory already deducted. It has to happen before any write.
    const itemInfos = new Map();
    if (!isTestSession) {
      for (const item of items) {
        const itemInfo = await getItemTypeInfo(item.menuItemId);
        const itemType = itemInfo.item_type || 'sellable';

        // Reject direct sales of ingredient and bulk_ingredient items
        if (itemType === 'ingredient' || itemType === 'bulk_ingredient') {
          return res.status(400).json({
            error: `Cannot sell ${itemType} items directly. Item: ${item.menuItemId}`
          });
        }

        itemInfos.set(item.menuItemId, itemInfo);
      }
    }

    let totalCogs = 0;
    let reimbursableCogs = 0;
    let orderId;

    // All writes below commit together or not at all. Previously each statement
    // auto-committed, so a failure part-way through (e.g. the CashApp update)
    // returned a 500 while leaving a complete order row with inventory already
    // deducted - the operator would re-ring the sale and it would double-count.
    await transaction(async () => {
      // Process inventory (skip for test sessions)
      if (!isTestSession) {
        for (const item of items) {
          const itemInfo = itemInfos.get(item.menuItemId);
          const itemType = itemInfo.item_type || 'sellable';

          if (itemType === 'composite' || itemInfo.is_composite === 1) {
            // Composite item - deduct from precise ingredients only
            const components = await getComponents(item.menuItemId);
            if (components.length > 0) {
              for (const comp of components) {
                // Skip bulk ingredients - they're reconciled at session close, not per-sale
                if (comp.is_bulk === 1 || comp.component_item_type === 'bulk_ingredient') {
                  // Track servings sold for bulk ingredients (for estimates/reporting)
                  // This doesn't deduct inventory but logs the usage
                  await run(
                    `INSERT INTO inventory_transactions
                     (menu_item_id, transaction_type, quantity_change, unit_cost_at_time, is_reimbursable, notes, created_by, session_id)
                     VALUES (?, 'bulk_usage', ?, 0, 0, ?, ?, ?)`,
                    [comp.component_item_id, item.quantity, `Bulk usage for composite item`, '', sessionId]
                  );
                  continue;
                }

                // Precise ingredient - deduct per sale
                const componentQuantity = (comp.quantity || 1) * item.quantity;
                const costInfo = await processInventoryItem(comp.component_item_id, componentQuantity, true, sessionId);
                totalCogs += costInfo.totalCost;
                reimbursableCogs += costInfo.reimbursableCost;
              }
            } else {
              // Fallback to direct deduction if no components found
              const costInfo = await processInventoryItem(item.menuItemId, item.quantity, false, sessionId);
              totalCogs += costInfo.totalCost;
              reimbursableCogs += costInfo.reimbursableCost;
            }
          } else {
            // Sellable item - direct 1:1 inventory deduction
            const costInfo = await processInventoryItem(item.menuItemId, item.quantity, false, sessionId);
            totalCogs += costInfo.totalCost;
            reimbursableCogs += costInfo.reimbursableCost;
          }
        }
      }

      // Flag as cogs_pending if we sold items but had no cost to book for them.
      // Comps count too: they take $0 in but their items still cost money, and
      // leaving them unflagged kept their cost out of session profit.
      const cogsPending = (!isTestSession && totalCogs === 0 && (finalTotal > 0 || isComp)) ? 1 : 0;

      // Insert the order
      const orderResult = await run(
        `INSERT INTO orders (session_id, subtotal, amount_tendered, change_given, discount_amount, discount_charged_to, discount_reason, final_total, is_comp, payment_method, cogs_total, cogs_reimbursable, cogs_pending)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [sessionId, subtotal, amountTendered || finalTotal, changeGiven, discount, discountChargedTo || null, discountReason || null, finalTotal, isComp ? 1 : 0, paymentMethod, totalCogs, reimbursableCogs, cogsPending]
      );

      orderId = orderResult.lastID;

      // Insert order items
      for (const item of items) {
        const lineTotal = item.unitPrice * item.quantity;
        await run(
          'INSERT INTO order_items (order_id, menu_item_id, quantity, unit_price, line_total) VALUES (?, ?, ?, ?, ?)',
          [orderId, item.menuItemId, item.quantity, item.unitPrice, lineTotal]
        );
      }

      // Skip side effects for test sessions
      if (!isTestSession) {
        // Handle CashApp payment
        if (paymentMethod === 'cashapp') {
          await run('UPDATE cashapp_account SET balance = balance + ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1', [finalTotal]);
          await run(
            `INSERT INTO cashapp_transactions (transaction_type, amount, order_id, session_id)
             VALUES ('sale', ?, ?, ?)`,
            [finalTotal, orderId, sessionId]
          );
          // CashApp goes straight to the purchaser: it reimburses them at the sale
          if (finalTotal > 0) {
            await run(
              `INSERT INTO reimbursement_ledger (entry_type, amount, session_id, reference_id, notes)
               VALUES ('cashapp_received', ?, ?, ?, 'CashApp payment auto-applied')`,
              [finalTotal, sessionId, orderId]
            );
          }
        }

        // Handle Zelle payment
        if (paymentMethod === 'zelle') {
          await run(
            `INSERT INTO zelle_payments (order_id, session_id, amount) VALUES (?, ?, ?)`,
            [orderId, sessionId, finalTotal]
          );
          await run(
            `INSERT INTO reimbursement_ledger (entry_type, amount, session_id, reference_id, notes)
             VALUES ('zelle_received', ?, ?, ?, 'Zelle payment auto-applied')`,
            [finalTotal, sessionId, orderId]
          );
        }

        // Record program charge if discount charged to another program
        if (discount > 0 && discountChargedTo && discountChargedTo !== session.program_id) {
          await run(
            `INSERT INTO program_charges (from_program_id, session_id, order_id, amount, charge_type, reason)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [discountChargedTo, sessionId, orderId, discount, isComp ? 'comp' : 'discount', discountReason || '']
          );
        }
      }
    });

    res.json({
      success: true,
      orderId,
      subtotal,
      discount,
      finalTotal,
      amountTendered: amountTendered || finalTotal,
      changeGiven,
      paymentMethod,
      cogs: totalCogs,
      cogsReimbursable: reimbursableCogs,
      isTest: isTestSession
    });
  } catch (err) {
    console.error('Order creation error:', err);
    res.status(500).json({ error: 'Database error: ' + err.message });
  }
});

// GET /api/orders/session/:sessionId - Get orders for a session
router.get('/session/:sessionId', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const rows = await all(
      `SELECT o.*,
       GROUP_CONCAT(oi.quantity || 'x ' || m.name) as items_summary
       FROM orders o
       LEFT JOIN order_items oi ON o.id = oi.order_id
       LEFT JOIN menu_items m ON oi.menu_item_id = m.id
       WHERE o.session_id = ?
       GROUP BY o.id
       ORDER BY o.created_at DESC`,
      [sessionId]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/orders/session/:sessionId/summary - Get sales summary for a session
router.get('/session/:sessionId/summary', async (req, res) => {
  try {
    const { sessionId } = req.params;

    const summary = await get(
      `SELECT
         COUNT(*) as total_orders,
         COALESCE(SUM(subtotal), 0) as total_sales,
         COALESCE(SUM(COALESCE(final_total, subtotal)), 0) as total_revenue,
         COALESCE(SUM(COALESCE(discount_amount, 0)), 0) as total_discounts,
         COALESCE(SUM(COALESCE(cogs_total, 0)), 0) as total_cogs,
         COALESCE(SUM(COALESCE(cogs_reimbursable, 0)), 0) as total_cogs_reimbursable,
         COALESCE(AVG(subtotal), 0) as average_order,
         COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN COALESCE(final_total, subtotal) ELSE 0 END), 0) as cash_total,
         COALESCE(SUM(CASE WHEN payment_method = 'cashapp' THEN COALESCE(final_total, subtotal) ELSE 0 END), 0) as cashapp_total,
         COALESCE(SUM(CASE WHEN payment_method = 'zelle' THEN COALESCE(final_total, subtotal) ELSE 0 END), 0) as zelle_total,
         SUM(CASE WHEN is_comp = 1 THEN 1 ELSE 0 END) as comp_count,
         COALESCE(SUM(CASE WHEN is_comp = 1 THEN COALESCE(discount_amount, 0) ELSE 0 END), 0) as comp_value
       FROM orders
       WHERE session_id = ?`,
      [sessionId]
    );

    const items = await all(
      `SELECT m.name, SUM(oi.quantity) as total_quantity, SUM(oi.line_total) as total_sales
       FROM order_items oi
       JOIN orders o ON oi.order_id = o.id
       JOIN menu_items m ON oi.menu_item_id = m.id
       WHERE o.session_id = ?
       GROUP BY m.id
       ORDER BY total_quantity DESC`,
      [sessionId]
    );

    res.json({
      ...summary,
      totalSales: summary.total_sales,
      totalDiscounts: summary.total_discounts,
      itemBreakdown: items
    });
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/orders/:id - Get a single order with items
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const order = await get('SELECT * FROM orders WHERE id = ?', [id]);
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const items = await all(
      `SELECT oi.*, m.name as item_name
       FROM order_items oi
       JOIN menu_items m ON oi.menu_item_id = m.id
       WHERE oi.order_id = ?`,
      [id]
    );

    res.json({ ...order, items });
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/orders/pending-cogs/sessions - Get sessions that have orders with pending COGS
router.get('/pending-cogs/sessions', async (req, res) => {
  try {
    const sessions = await all(
      `SELECT cs.id, cs.name, cs.status, cs.created_at,
         COUNT(o.id) as pending_orders,
         COALESCE(SUM(o.final_total), 0) as pending_revenue
       FROM concession_sessions cs
       JOIN orders o ON o.session_id = cs.id AND o.cogs_pending = 1
       GROUP BY cs.id
       ORDER BY cs.created_at DESC`
    );
    res.json(sessions);
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

// POST /api/orders/recalculate-cogs/:sessionId - Recalculate COGS for pending orders in a session
router.post('/recalculate-cogs/:sessionId', async (req, res) => {
  try {
    const { sessionId } = req.params;

    // Get all pending orders for this session
    const pendingOrders = await all(
      'SELECT id FROM orders WHERE session_id = ? AND cogs_pending = 1',
      [sessionId]
    );

    if (pendingOrders.length === 0) {
      return res.json({ success: true, message: 'No pending orders to recalculate', updated: 0 });
    }

    let totalUpdated = 0;
    let totalCogsAdded = 0;

    for (const order of pendingOrders) {
      // Get order items
      const orderItems = await all(
        'SELECT oi.*, mi.item_type, mi.is_composite FROM order_items oi JOIN menu_items mi ON oi.menu_item_id = mi.id WHERE oi.order_id = ?',
        [order.id]
      );

      let orderCogs = 0;
      let orderReimbursable = 0;

      for (const item of orderItems) {
        const itemType = item.item_type || 'sellable';

        if (itemType === 'composite' || item.is_composite === 1) {
          const components = await getComponents(item.menu_item_id);
          for (const comp of components) {
            if (comp.is_bulk === 1 || comp.component_item_type === 'bulk_ingredient') continue;
            const qty = (comp.quantity || 1) * item.quantity;
            const { unitCost, isReimbursable } = await getLastPricedUnitCost(comp.component_item_id);
            orderCogs += unitCost * qty;
            if (isReimbursable) orderReimbursable += unitCost * qty;
          }
        } else {
          const { unitCost, isReimbursable } = await getLastPricedUnitCost(item.menu_item_id);
          orderCogs += unitCost * item.quantity;
          if (isReimbursable) orderReimbursable += unitCost * item.quantity;
        }
      }

      // Update the order with calculated COGS
      await run(
        'UPDATE orders SET cogs_total = ?, cogs_reimbursable = ?, cogs_pending = 0 WHERE id = ?',
        [orderCogs, orderReimbursable, order.id]
      );

      totalUpdated++;
      totalCogsAdded += orderCogs;
    }

    // Recalculate session profit if session is closed.
    // The program balance was already credited the old profit at close, so it has
    // to move by the delta - otherwise it drifts from the sum of session profits.
    let profitAdjustment = null;
    const session = await get(
      'SELECT status, profit, program_id, bulk_cogs FROM concession_sessions WHERE id = ?',
      [sessionId]
    );
    if (session && session.status === 'closed') {
      const totals = await get(
        `SELECT COALESCE(SUM(COALESCE(final_total, subtotal)), 0) as revenue,
                COALESCE(SUM(COALESCE(cogs_total, 0)), 0) as cogs
         FROM orders WHERE session_id = ?`,
        [sessionId]
      );
      const oldProfit = session.profit || 0;
      const newProfit = totals.revenue - (totals.cogs + (session.bulk_cogs || 0));
      const delta = newProfit - oldProfit;

      // The cogs_owed entry posted at close reflects the COGS known at that time.
      // Backfilling COGS means more was actually owed, so post the difference as a
      // further cogs_owed entry - reports sum this entry_type, so it reconciles.
      const ledger = await get(
        `SELECT COALESCE(SUM(amount), 0) as owed
         FROM reimbursement_ledger
         WHERE session_id = ? AND entry_type = 'cogs_owed'`,
        [sessionId]
      );
      const cogsOwedDelta = totals.cogs - (ledger.owed || 0);
      const postLedgerAdjustment = Math.abs(cogsOwedDelta) > 0.005;

      await transaction(async ({ run: txRun }) => {
        await txRun('UPDATE concession_sessions SET profit = ? WHERE id = ?', [newProfit, sessionId]);
        if (delta !== 0 && session.program_id) {
          await txRun(
            'UPDATE cashbox_programs SET balance = balance + ? WHERE id = ?',
            [delta, session.program_id]
          );
        }
        if (postLedgerAdjustment) {
          await txRun(
            `INSERT INTO reimbursement_ledger (entry_type, amount, session_id, notes)
             VALUES ('cogs_owed', ?, ?, 'COGS recalculation adjustment')`,
            [cogsOwedDelta, sessionId]
          );
        }
      });

      profitAdjustment = {
        oldProfit: Math.round(oldProfit * 100) / 100,
        newProfit: Math.round(newProfit * 100) / 100,
        delta: Math.round(delta * 100) / 100,
        reimbursementAdjustment: postLedgerAdjustment ? Math.round(cogsOwedDelta * 100) / 100 : 0
      };
    }

    res.json({
      success: true,
      updated: totalUpdated,
      totalCogsAdded: Math.round(totalCogsAdded * 100) / 100,
      profitAdjustment,
      message: `Recalculated COGS for ${totalUpdated} orders`
    });
  } catch (err) {
    console.error('COGS recalculation error:', err);
    res.status(500).json({ error: 'Database error: ' + err.message });
  }
});

module.exports = router;
module.exports.deductFromLots = deductFromLots;
module.exports.getLastPricedUnitCost = getLastPricedUnitCost;
