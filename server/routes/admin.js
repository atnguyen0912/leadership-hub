const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const { getDb } = require('../database');
const { runBooksCheck } = require('../utils/booksCheck');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '../../data/leadership-hub.db');
const DATA_DIR = path.dirname(DB_PATH);

// POST /api/admin/archive-year - Archive data before a cutoff date and reset
// GET /api/admin/books-check - Read-only audit of cost, profit and reimbursement
router.get('/books-check', async (req, res) => {
  try {
    res.json(await runBooksCheck());
  } catch (err) {
    res.status(500).json({ error: 'Books check failed: ' + err.message });
  }
});

// The year-end "archive" used to delete everything before a cutoff date
// (hours, sessions, orders, receipts, money records) and zero all stock,
// keeping only a backup file. Past years are meant to stay viewable in the app,
// so it is turned off; POST /backups makes a backup without deleting anything.
router.post('/archive-year', (req, res) => {
  res.status(410).json({ error: 'Archiving is turned off: past years now stay in the app. Use "Back up now" to save a copy.' });
});

// POST /api/admin/backups - Save a consistent copy of the database (deletes nothing)
router.post('/backups', (req, res) => {
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const filename = `leadership-backup-${stamp}.db`;
  const target = path.join(DATA_DIR, filename);
  if (fs.existsSync(target)) return res.status(409).json({ error: 'A backup was just made; try again in a moment' });
  getDb().run('VACUUM INTO ?', [target], (err) => {
    if (err) return res.status(500).json({ error: `Backup failed: ${err.message}` });
    res.json({ success: true, filename });
  });
});

// GET /api/admin/backups - List available backup files
router.get('/backups', (req, res) => {
  try {
    const files = fs.readdirSync(DATA_DIR)
      .filter(f => f.startsWith('leadership-backup-') && f.endsWith('.db'))
      .map(f => {
        const stats = fs.statSync(path.join(DATA_DIR, f));
        return {
          filename: f,
          size: stats.size,
          sizeFormatted: `${(stats.size / (1024 * 1024)).toFixed(1)} MB`,
          created: stats.mtime.toISOString()
        };
      })
      .sort((a, b) => new Date(b.created) - new Date(a.created));

    res.json(files);
  } catch (err) {
    res.json([]);
  }
});

// GET /api/admin/backups/:filename - Download a backup file
router.get('/backups/:filename', (req, res) => {
  const { filename } = req.params;

  // Sanitize filename to prevent path traversal
  if (!filename.startsWith('leadership-backup-') || !filename.endsWith('.db') || filename.includes('..')) {
    return res.status(400).json({ error: 'Invalid backup filename' });
  }

  const filePath = path.join(DATA_DIR, filename);

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Backup not found' });
  }

  res.download(filePath, filename);
});

// POST /api/admin/sync-inventory - Recalculate quantity_on_hand from inventory_lots
router.post('/sync-inventory', (req, res) => {
  const db = getDb();
  // Set quantity_on_hand to sum of quantity_remaining across all lots for each item
  db.run(
    `UPDATE menu_items SET quantity_on_hand = COALESCE(
      (SELECT SUM(quantity_remaining) FROM inventory_lots WHERE inventory_lots.menu_item_id = menu_items.id AND quantity_remaining > 0),
      0
    )`,
    function (err) {
      if (err) {
        return res.status(500).json({ error: err.message });
      }
      res.json({ success: true, itemsUpdated: this.changes });
    }
  );
});

// POST /api/admin/deduct-session-sales - Deduct sold items from inventory for a session or date
router.post('/deduct-session-sales', (req, res) => {
  const { date, sessionId } = req.body;
  if (!date && !sessionId) {
    return res.status(400).json({ error: 'Date (YYYY-MM-DD) or sessionId required' });
  }

  const db = getDb();

  const whereClause = sessionId ? 'o.session_id = ?' : 'DATE(o.created_at) = ?';
  const whereParam = sessionId || date;

  // Get all order items from orders matching the filter
  db.all(
    `SELECT oi.menu_item_id, SUM(oi.quantity) as total_sold, mi.name, mi.item_type, mi.is_composite
     FROM order_items oi
     JOIN orders o ON oi.order_id = o.id
     JOIN menu_items mi ON oi.menu_item_id = mi.id
     WHERE ${whereClause}
     GROUP BY oi.menu_item_id`,
    [whereParam],
    (err, soldItems) => {
      if (err) {
        return res.status(500).json({ error: err.message });
      }

      if (!soldItems || soldItems.length === 0) {
        return res.json({ success: true, message: 'No sales found for that date', deductions: [] });
      }

      const deductions = [];
      let pending = 0;

      // For each sold item, get its components if composite, otherwise deduct directly
      soldItems.forEach(sold => {
        pending++;
        const itemType = sold.item_type || 'sellable';

        if (itemType === 'composite' || sold.is_composite === 1) {
          // Get components and deduct them
          db.all(
            'SELECT component_item_id, quantity, is_bulk FROM menu_item_components WHERE menu_item_id = ?',
            [sold.menu_item_id],
            (err2, components) => {
              if (!err2 && components && components.length > 0) {
                components.forEach(comp => {
                  if (comp.is_bulk) return; // Skip bulk
                  const deductQty = (comp.quantity || 1) * sold.total_sold;
                  db.run(
                    'UPDATE menu_items SET quantity_on_hand = quantity_on_hand - ? WHERE id = ?',
                    [deductQty, comp.component_item_id]
                  );
                  deductions.push({ itemId: comp.component_item_id, quantity: deductQty, reason: `component of ${sold.name}` });
                });
              }
              pending--;
              if (pending === 0) res.json({ success: true, deductions });
            }
          );
        } else {
          // Direct deduction for sellable items
          db.run(
            'UPDATE menu_items SET quantity_on_hand = quantity_on_hand - ? WHERE id = ?',
            [sold.total_sold, sold.menu_item_id]
          );
          deductions.push({ itemId: sold.menu_item_id, name: sold.name, quantity: sold.total_sold });
          pending--;
          if (pending === 0) res.json({ success: true, deductions });
        }
      });
    }
  );
});

// POST /api/admin/reset-inventory - One-time reset of all inventory counts
router.post('/reset-inventory', (req, res) => {
  const db = getDb();
  db.run(
    'UPDATE menu_items SET quantity_on_hand = 0, last_inventory_check = NULL, last_checked_by = NULL',
    function (err) {
      if (err) {
        return res.status(500).json({ error: err.message });
      }
      res.json({ success: true, itemsReset: this.changes });
    }
  );
});

module.exports = router;
