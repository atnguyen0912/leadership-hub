/**
 * Database Migrations System
 * 
 * This module handles database schema changes in a controlled way. Instead of running
 * ALTER TABLE commands on every server startup (which causes errors and is inefficient),
 * we track which migrations have been run and only apply new ones.
 * 
 * How it works:
 * 1. We keep a 'migrations' table that tracks which migrations have been applied
 * 2. Each migration has a unique name (like '001_add_is_lead_column')
 * 3. Before running a migration, we check if it's already been applied
 * 4. If not, we run it and record it as complete
 */

const { getDb } = require('../database');

/**
 * Initialize the migrations tracking table
 * This table keeps a record of all migrations that have been run
 */
function initMigrationsTable(db) {
  return new Promise((resolve, reject) => {
    db.run(`
      CREATE TABLE IF NOT EXISTS migrations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE NOT NULL,
        applied_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

/**
 * Check if a migration has already been applied
 * 
 * @param {Object} db - Database connection
 * @param {string} migrationName - Name of the migration to check
 * @returns {Promise<boolean>} True if migration has been applied, false otherwise
 */
function hasMigrationBeenApplied(db, migrationName) {
  return new Promise((resolve, reject) => {
    db.get(
      'SELECT id FROM migrations WHERE name = ?',
      [migrationName],
      (err, row) => {
        if (err) reject(err);
        else resolve(!!row);
      }
    );
  });
}

/**
 * Mark a migration as applied
 * 
 * @param {Object} db - Database connection
 * @param {string} migrationName - Name of the migration
 */
function markMigrationAsApplied(db, migrationName) {
  return new Promise((resolve, reject) => {
    db.run(
      'INSERT INTO migrations (name) VALUES (?)',
      [migrationName],
      (err) => {
        if (err) reject(err);
        else resolve();
      }
    );
  });
}

/**
 * Run a single migration if it hasn't been applied yet
 * 
 * @param {Object} db - Database connection
 * @param {string} name - Migration name
 * @param {Function} migrationFn - Function that performs the migration
 */
async function runMigration(db, name, migrationFn) {
  const hasBeenApplied = await hasMigrationBeenApplied(db, name);
  
  if (hasBeenApplied) {
    console.log(`✓ Migration '${name}' already applied, skipping`);
    return;
  }

  try {
    console.log(`Running migration: ${name}`);
    await migrationFn(db);
    await markMigrationAsApplied(db, name);
    console.log(`✓ Migration '${name}' completed successfully`);
  } catch (err) {
    // Some migrations might fail if the column already exists from old system
    // Log the error but don't crash - we'll mark it as applied anyway
    console.log(`⚠ Migration '${name}' failed (possibly already applied): ${err.message}`);
    await markMigrationAsApplied(db, name);
  }
}

/**
 * All database migrations
 * Each migration is a function that makes a specific database change
 */
const migrations = [
  {
    name: '001_add_is_lead_to_students',
    run: (db) => new Promise((resolve, reject) => {
      db.run('ALTER TABLE students ADD COLUMN is_lead INTEGER DEFAULT 0', (err) => {
        // Ignore "duplicate column" errors
        if (err && !err.message.includes('duplicate column')) reject(err);
        else resolve();
      });
    })
  },
  {
    name: '002_add_lead_type_to_students',
    run: (db) => new Promise((resolve, reject) => {
      db.run('ALTER TABLE students ADD COLUMN lead_type TEXT DEFAULT NULL', (err) => {
        if (err && !err.message.includes('duplicate column')) reject(err);
        else resolve();
      });
    })
  },
  {
    name: '003_add_item_to_hours',
    run: (db) => new Promise((resolve, reject) => {
      db.run('ALTER TABLE hours ADD COLUMN item TEXT DEFAULT \'\'', (err) => {
        if (err && !err.message.includes('duplicate column')) reject(err);
        else resolve();
      });
    })
  },
  {
    name: '004_add_hour_type_to_hours',
    run: (db) => new Promise((resolve, reject) => {
      db.run('ALTER TABLE hours ADD COLUMN hour_type TEXT DEFAULT \'other\'', (err) => {
        if (err && !err.message.includes('duplicate column')) reject(err);
        else resolve();
      });
    })
  },
  {
    name: '005_add_grid_columns_to_menu_items',
    run: async (db) => {
      const columns = [
        'ALTER TABLE menu_items ADD COLUMN grid_row INTEGER DEFAULT 0',
        'ALTER TABLE menu_items ADD COLUMN grid_col INTEGER DEFAULT 0',
        'ALTER TABLE menu_items ADD COLUMN row_span INTEGER DEFAULT 1',
        'ALTER TABLE menu_items ADD COLUMN col_span INTEGER DEFAULT 1'
      ];
      
      for (const sql of columns) {
        await new Promise((resolve) => {
          db.run(sql, (err) => {
            // Ignore duplicate column errors
            resolve();
          });
        });
      }
    }
  },
  {
    name: '006_add_is_test_to_concession_sessions',
    run: (db) => new Promise((resolve, reject) => {
      db.run('ALTER TABLE concession_sessions ADD COLUMN is_test INTEGER DEFAULT 0', (err) => {
        if (err && !err.message.includes('duplicate column')) reject(err);
        else resolve();
      });
    })
  },
  {
    name: '007_add_inventory_columns_to_menu_items',
    run: async (db) => {
      const columns = [
        'ALTER TABLE menu_items ADD COLUMN unit_cost REAL DEFAULT 0',
        'ALTER TABLE menu_items ADD COLUMN quantity_on_hand INTEGER DEFAULT 0',
        'ALTER TABLE menu_items ADD COLUMN track_inventory INTEGER DEFAULT 1',
        'ALTER TABLE menu_items ADD COLUMN is_composite INTEGER DEFAULT 0',
        'ALTER TABLE menu_items ADD COLUMN is_supply INTEGER DEFAULT 0',
        'ALTER TABLE menu_items ADD COLUMN default_purchase_quantity INTEGER DEFAULT NULL',
        'ALTER TABLE menu_items ADD COLUMN fill_percentage INTEGER DEFAULT 100',
        'ALTER TABLE menu_items ADD COLUMN is_liquid INTEGER DEFAULT 0'
      ];
      
      for (const sql of columns) {
        await new Promise((resolve) => {
          db.run(sql, () => resolve());
        });
      }
    }
  },
  {
    name: '008_add_crv_columns_to_purchase_items',
    run: async (db) => {
      const columns = [
        'ALTER TABLE purchase_items ADD COLUMN crv_per_unit REAL DEFAULT 0',
        'ALTER TABLE purchase_items ADD COLUMN crv_total REAL DEFAULT 0'
      ];

      for (const sql of columns) {
        await new Promise((resolve) => {
          db.run(sql, () => resolve());
        });
      }
    }
  },
  {
    name: '009_add_balance_to_cashbox_programs',
    run: (db) => new Promise((resolve, reject) => {
      db.run('ALTER TABLE cashbox_programs ADD COLUMN balance REAL DEFAULT 0', (err) => {
        if (err && !err.message.includes('duplicate column')) reject(err);
        else resolve();
      });
    })
  },
  {
    name: '010_add_settlement_columns_to_losses',
    run: async (db) => {
      const columns = [
        'ALTER TABLE losses ADD COLUMN settled_to TEXT DEFAULT NULL',
        'ALTER TABLE losses ADD COLUMN settled_at DATETIME DEFAULT NULL',
        'ALTER TABLE losses ADD COLUMN settled_by TEXT DEFAULT NULL',
        'ALTER TABLE losses ADD COLUMN settlement_notes TEXT DEFAULT NULL',
        'ALTER TABLE losses ADD COLUMN created_by TEXT DEFAULT NULL'
      ];

      for (const sql of columns) {
        await new Promise((resolve) => {
          db.run(sql, () => resolve());
        });
      }

      // Copy recorded_by to created_by for existing records
      await new Promise((resolve) => {
        db.run('UPDATE losses SET created_by = recorded_by WHERE created_by IS NULL', () => resolve());
      });
    }
  },
  // =====================
  // PHASE 1: Enhanced Inventory & Component System
  // =====================
  {
    name: '011_add_item_type_to_menu_items',
    run: async (db) => {
      // Add item_type column
      await new Promise((resolve) => {
        db.run("ALTER TABLE menu_items ADD COLUMN item_type TEXT DEFAULT 'sellable'", () => resolve());
      });

      // Migrate existing data based on current flags
      // Items with is_composite = 1 → 'composite'
      await new Promise((resolve) => {
        db.run("UPDATE menu_items SET item_type = 'composite' WHERE is_composite = 1", () => resolve());
      });

      // Items with is_supply = 1 → 'bulk_ingredient'
      await new Promise((resolve) => {
        db.run("UPDATE menu_items SET item_type = 'bulk_ingredient' WHERE is_supply = 1", () => resolve());
      });

      // Items with no price that are used as components → 'ingredient'
      await new Promise((resolve) => {
        db.run(`
          UPDATE menu_items SET item_type = 'ingredient'
          WHERE price IS NULL
          AND id IN (SELECT DISTINCT component_item_id FROM menu_item_components)
          AND item_type = 'sellable'
        `, () => resolve());
      });
    }
  },
  {
    name: '012_add_bulk_ingredient_fields_to_menu_items',
    run: async (db) => {
      const columns = [
        "ALTER TABLE menu_items ADD COLUMN container_name TEXT",
        "ALTER TABLE menu_items ADD COLUMN servings_per_container INTEGER",
        "ALTER TABLE menu_items ADD COLUMN cost_per_container REAL"
      ];

      for (const sql of columns) {
        await new Promise((resolve) => {
          db.run(sql, () => resolve());
        });
      }
    }
  },
  {
    name: '013_add_inventory_verification_to_menu_items',
    run: async (db) => {
      const columns = [
        "ALTER TABLE menu_items ADD COLUMN last_inventory_check DATE",
        "ALTER TABLE menu_items ADD COLUMN last_checked_by TEXT"
      ];

      for (const sql of columns) {
        await new Promise((resolve) => {
          db.run(sql, () => resolve());
        });
      }
    }
  },
  {
    name: '014_add_is_bulk_to_menu_item_components',
    run: (db) => new Promise((resolve) => {
      db.run("ALTER TABLE menu_item_components ADD COLUMN is_bulk INTEGER DEFAULT 0", () => resolve());
    })
  },
  {
    name: '015_add_inventory_verification_to_sessions',
    run: async (db) => {
      const columns = [
        "ALTER TABLE concession_sessions ADD COLUMN inventory_verified_at_start INTEGER DEFAULT 0",
        "ALTER TABLE concession_sessions ADD COLUMN inventory_verified_at_end INTEGER DEFAULT 0",
        "ALTER TABLE concession_sessions ADD COLUMN start_verified_by TEXT",
        "ALTER TABLE concession_sessions ADD COLUMN end_verified_by TEXT"
      ];

      for (const sql of columns) {
        await new Promise((resolve) => {
          db.run(sql, () => resolve());
        });
      }
    }
  },
  {
    name: '016_create_session_bulk_inventory_table',
    run: (db) => new Promise((resolve, reject) => {
      db.run(`
        CREATE TABLE IF NOT EXISTS session_bulk_inventory (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          session_id INTEGER NOT NULL,
          menu_item_id INTEGER NOT NULL,
          starting_containers REAL NOT NULL,
          ending_containers REAL,
          containers_used REAL,
          notes TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (session_id) REFERENCES concession_sessions(id),
          FOREIGN KEY (menu_item_id) REFERENCES menu_items(id)
        )
      `, (err) => {
        if (err) reject(err);
        else resolve();
      });
    })
  },
  {
    name: '017_create_inventory_verifications_table',
    run: (db) => new Promise((resolve, reject) => {
      db.run(`
        CREATE TABLE IF NOT EXISTS inventory_verifications (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          menu_item_id INTEGER NOT NULL,
          session_id INTEGER,
          verification_type TEXT CHECK (verification_type IN ('start', 'end', 'standalone')),
          system_quantity REAL NOT NULL,
          actual_quantity REAL NOT NULL,
          discrepancy REAL,
          verified_by TEXT,
          notes TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (menu_item_id) REFERENCES menu_items(id),
          FOREIGN KEY (session_id) REFERENCES concession_sessions(id)
        )
      `, (err) => {
        if (err) reject(err);
        else resolve();
      });
    })
  },
  {
    name: '018_create_inventory_tracking_tables',
    run: async (db) => {
      // 1. inventory_lots — FIFO lot tracking for purchases
      await new Promise((resolve, reject) => {
        db.run(`
          CREATE TABLE IF NOT EXISTS inventory_lots (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            menu_item_id INTEGER NOT NULL,
            purchase_item_id INTEGER,
            quantity_original REAL NOT NULL DEFAULT 0,
            quantity_remaining REAL NOT NULL DEFAULT 0,
            unit_cost REAL NOT NULL DEFAULT 0,
            is_reimbursable INTEGER DEFAULT 0,
            purchase_date DATE,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (menu_item_id) REFERENCES menu_items(id),
            FOREIGN KEY (purchase_item_id) REFERENCES purchase_items(id)
          )
        `, (err) => {
          if (err) reject(err);
          else resolve();
        });
      });

      // 2. inventory_transactions — Audit log for all inventory movements
      await new Promise((resolve, reject) => {
        db.run(`
          CREATE TABLE IF NOT EXISTS inventory_transactions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            menu_item_id INTEGER NOT NULL,
            transaction_type TEXT NOT NULL,
            quantity_change REAL NOT NULL DEFAULT 0,
            unit_cost_at_time REAL,
            is_reimbursable INTEGER DEFAULT 0,
            reference_id INTEGER,
            notes TEXT,
            created_by TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (menu_item_id) REFERENCES menu_items(id)
          )
        `, (err) => {
          if (err) reject(err);
          else resolve();
        });
      });

      // 3. inventory_counts — Physical count reconciliation
      await new Promise((resolve, reject) => {
        db.run(`
          CREATE TABLE IF NOT EXISTS inventory_counts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id INTEGER,
            menu_item_id INTEGER NOT NULL,
            expected_quantity REAL NOT NULL DEFAULT 0,
            actual_quantity REAL NOT NULL DEFAULT 0,
            discrepancy REAL DEFAULT 0,
            cost_impact REAL DEFAULT 0,
            counted_by TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (session_id) REFERENCES concession_sessions(id),
            FOREIGN KEY (menu_item_id) REFERENCES menu_items(id)
          )
        `, (err) => {
          if (err) reject(err);
          else resolve();
        });
      });

      // Performance indexes
      await new Promise((resolve) => {
        db.run('CREATE INDEX IF NOT EXISTS idx_inventory_lots_menu_item ON inventory_lots(menu_item_id)', () => resolve());
      });
      await new Promise((resolve) => {
        db.run('CREATE INDEX IF NOT EXISTS idx_inventory_transactions_menu_item ON inventory_transactions(menu_item_id)', () => resolve());
      });
      await new Promise((resolve) => {
        db.run('CREATE INDEX IF NOT EXISTS idx_inventory_counts_session ON inventory_counts(session_id)', () => resolve());
      });
    }
  }
  ,
  {
    name: '019_add_missing_orders_columns',
    run: async (db) => {
      const columns = [
        "ALTER TABLE orders ADD COLUMN discount_amount REAL DEFAULT 0",
        "ALTER TABLE orders ADD COLUMN discount_charged_to TEXT",
        "ALTER TABLE orders ADD COLUMN discount_reason TEXT",
        "ALTER TABLE orders ADD COLUMN final_total REAL",
        "ALTER TABLE orders ADD COLUMN is_comp INTEGER DEFAULT 0",
        "ALTER TABLE orders ADD COLUMN payment_method TEXT DEFAULT 'cash'",
        "ALTER TABLE orders ADD COLUMN cogs_total REAL DEFAULT 0",
        "ALTER TABLE orders ADD COLUMN cogs_reimbursable REAL DEFAULT 0"
      ];
      for (const sql of columns) {
        await new Promise((resolve) => {
          db.run(sql, () => resolve());
        });
      }
    }
  }
  ,
  {
    name: '020_create_menu_item_price_history',
    run: async (db) => {
      await new Promise((resolve, reject) => {
        db.run(`
          CREATE TABLE IF NOT EXISTS menu_item_price_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            menu_item_id INTEGER NOT NULL,
            old_price REAL,
            new_price REAL,
            changed_by TEXT,
            changed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (menu_item_id) REFERENCES menu_items(id)
          )
        `, (err) => {
          if (err) reject(err);
          else resolve();
        });
      });

      await new Promise((resolve) => {
        db.run('CREATE INDEX IF NOT EXISTS idx_price_history_menu_item ON menu_item_price_history(menu_item_id)', () => resolve());
      });
    }
  }
  ,
  {
    name: '021_add_cogs_pending_to_orders',
    run: async (db) => {
      await new Promise((resolve) => {
        db.run("ALTER TABLE orders ADD COLUMN cogs_pending INTEGER DEFAULT 0", () => resolve());
      });
      // Mark any existing orders with cogs_total = 0 and non-zero subtotal as pending
      await new Promise((resolve) => {
        db.run("UPDATE orders SET cogs_pending = 1 WHERE cogs_total = 0 AND subtotal > 0 AND is_comp = 0", () => resolve());
      });
    }
  }
  ,
  {
    name: '022_add_is_former_to_students',
    run: (db) => new Promise((resolve) => {
      db.run("ALTER TABLE students ADD COLUMN is_former INTEGER DEFAULT 0", () => resolve());
    })
  }
  ,
  {
    name: '023_add_session_id_to_inventory_transactions',
    run: (db) => new Promise((resolve) => {
      db.run("ALTER TABLE inventory_transactions ADD COLUMN session_id INTEGER", () => resolve());
    })
  }
  ,
  {
    // Bulk ingredients are not deducted per-sale (they carry no lot cost), so their
    // cost never reached COGS. End-of-session container counts now book it here.
    name: '024_add_bulk_cogs_to_sessions',
    run: (db) => new Promise((resolve) => {
      db.run("ALTER TABLE concession_sessions ADD COLUMN bulk_cogs REAL DEFAULT 0", () => resolve());
    })
  }
  ,
  {
    // These three tables were referenced by the order and session-close paths but
    // created nowhere, so CashApp orders, cross-program discount charges and
    // session close all failed with "no such table". Columns are taken from the
    // INSERT/SELECT statements that use them.
    name: '025_create_missing_cashapp_and_charge_tables',
    run: async (db) => {
      await new Promise((resolve) => {
        db.run(`
          CREATE TABLE IF NOT EXISTS cashapp_account (
            id INTEGER PRIMARY KEY,
            balance REAL NOT NULL DEFAULT 0,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          )
        `, () => resolve());
      });
      // Singleton row - every caller addresses id = 1
      await new Promise((resolve) => {
        db.run("INSERT OR IGNORE INTO cashapp_account (id, balance) VALUES (1, 0)", () => resolve());
      });
      await new Promise((resolve) => {
        db.run(`
          CREATE TABLE IF NOT EXISTS cashapp_transactions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            transaction_type TEXT NOT NULL,
            amount REAL NOT NULL,
            order_id INTEGER,
            session_id INTEGER,
            notes TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (session_id) REFERENCES concession_sessions(id)
          )
        `, () => resolve());
      });
      await new Promise((resolve) => {
        db.run(`
          CREATE TABLE IF NOT EXISTS program_charges (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            from_program_id TEXT NOT NULL,
            session_id INTEGER,
            order_id INTEGER,
            amount REAL NOT NULL,
            charge_type TEXT,
            reason TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (session_id) REFERENCES concession_sessions(id)
          )
        `, () => resolve());
      });
    }
  }
  ,
  {
    // Distinguishes bulk COGS taken from a real end-of-session container count
    // ('counted') from one derived from per-serving usage when the operator
    // skipped verification ('estimated').
    name: '026_add_bulk_cogs_source_to_sessions',
    run: (db) => new Promise((resolve) => {
      db.run("ALTER TABLE concession_sessions ADD COLUMN bulk_cogs_source TEXT", () => resolve());
    })
  }
  ,
  {
    // Every program balance change that is not a session close or a loss
    // settlement: manual deposits/withdrawals, profit distributions, comp or
    // discount charges. Lets a program's history add up to its balance.
    name: '027_create_program_transactions',
    run: (db) => new Promise((resolve, reject) => {
      db.run(`
        CREATE TABLE IF NOT EXISTS program_transactions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          program_id INTEGER NOT NULL,
          transaction_type TEXT NOT NULL,
          amount REAL NOT NULL,
          session_id INTEGER,
          reference_id INTEGER,
          description TEXT,
          created_by TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (program_id) REFERENCES cashbox_programs(id)
        )
      `, (err) => (err ? reject(err) : resolve()));
    })
  }
  ,
  {
    // The ledger only accepted 5 entry types, so settling a loss to
    // reimbursement (loss_offset) always failed. Rebuild it with every type the
    // code writes. SQLite can't alter a CHECK, so copy into a new table.
    name: '027a_widen_reimbursement_ledger_types',
    run: (db) => new Promise((resolve, reject) => {
      const fail = (err) => { if (err) { db.run('ROLLBACK'); reject(err); } };
      db.serialize(() => {
        db.run('BEGIN', fail);
        db.run(`CREATE TABLE reimbursement_ledger_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entry_type TEXT CHECK (entry_type IN ('cogs_owed', 'bulk_owed', 'supply_owed', 'asb_loss', 'loss_offset', 'zelle_received', 'cashapp_received', 'cashapp_withdrawal', 'cashbox_reimbursement')),
          amount REAL NOT NULL,
          session_id INTEGER,
          reference_id INTEGER,
          notes TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`, fail);
        db.run(`INSERT INTO reimbursement_ledger_new (id, entry_type, amount, session_id, reference_id, notes, created_at)
                SELECT id, entry_type, amount, session_id, reference_id, notes, created_at FROM reimbursement_ledger`, fail);
        db.run('DROP TABLE reimbursement_ledger', fail);
        db.run('ALTER TABLE reimbursement_ledger_new RENAME TO reimbursement_ledger', fail);
        db.run('COMMIT', (err) => (err ? reject(err) : resolve()));
      });
    })
  },
  {
    // Reimbursement policy (Dec 2026): CashApp sales reimburse the purchaser at
    // the sale, like Zelle; bulk ingredient cost is owed to the purchaser.
    // Post both for past sessions. Runs once; the NOT EXISTS guards keep it
    // from double posting if it is ever re-run.
    name: '028_backfill_cashapp_received_and_bulk_owed',
    run: (db) => new Promise((resolve, reject) => {
      db.serialize(() => {
        db.run(`
          INSERT INTO reimbursement_ledger (entry_type, amount, session_id, reference_id, notes, created_at)
          SELECT 'cashapp_received', COALESCE(o.final_total, o.subtotal), o.session_id, o.id,
                 'CashApp payment (posted when CashApp became reimbursement at sale)', o.created_at
          FROM orders o JOIN concession_sessions cs ON cs.id = o.session_id
          WHERE o.payment_method = 'cashapp' AND COALESCE(cs.is_test, 0) = 0
            AND COALESCE(o.final_total, o.subtotal) > 0
            AND NOT EXISTS (SELECT 1 FROM reimbursement_ledger rl
                            WHERE rl.entry_type = 'cashapp_received' AND rl.reference_id = o.id)
        `, (err) => { if (err) reject(err); });
        db.run(`
          INSERT INTO reimbursement_ledger (entry_type, amount, session_id, notes, created_at)
          SELECT 'bulk_owed', cs.bulk_cogs, cs.id, 'Bulk ingredients used - ' || cs.name, COALESCE(cs.closed_at, CURRENT_TIMESTAMP)
          FROM concession_sessions cs
          WHERE cs.status = 'closed' AND COALESCE(cs.is_test, 0) = 0 AND COALESCE(cs.bulk_cogs, 0) > 0
            AND NOT EXISTS (SELECT 1 FROM reimbursement_ledger rl
                            WHERE rl.entry_type = 'bulk_owed' AND rl.session_id = cs.id)
        `, (err) => (err ? reject(err) : resolve()));
      });
    })
  }
  ,
  {
    // Which program pays for a supply line on a receipt (see utils/supplyCharges.js)
    name: '029_add_charge_program_to_purchase_items',
    run: (db) => new Promise((resolve) => {
      db.run('ALTER TABLE purchase_items ADD COLUMN charge_program_id INTEGER', () => resolve());
    })
  }
  ,
  {
    // Bank deposits of session profit, split by program (see utils/deposits.js)
    name: '030_create_deposits',
    run: (db) => new Promise((resolve, reject) => {
      db.serialize(() => {
        db.run(`CREATE TABLE IF NOT EXISTS deposits (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          deposit_date DATE NOT NULL,
          total REAL NOT NULL,
          notes TEXT,
          created_by TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`, (err) => { if (err) reject(err); });
        db.run(`CREATE TABLE IF NOT EXISTS deposit_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          deposit_id INTEGER NOT NULL REFERENCES deposits(id) ON DELETE CASCADE,
          program_id INTEGER NOT NULL,
          amount REAL NOT NULL
        )`, (err) => (err ? reject(err) : resolve()));
      });
    })
  }
  ,
  {
    // Events with sign-up shifts (routes/events.js). Event types: spirit_week,
    // concessions. Attendance confirmed by a manager logs the hours (hours_id).
    // "events" leads become spirit week leads.
    name: '031_event_shifts_and_signups',
    run: (db) => new Promise((resolve, reject) => {
      const fail = (err) => { if (err && !/duplicate column/.test(err.message)) reject(err); };
      db.serialize(() => {
        db.run("ALTER TABLE events ADD COLUMN event_type TEXT DEFAULT 'concessions'", fail);
        db.run(`CREATE TABLE IF NOT EXISTS event_shifts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          event_id INTEGER NOT NULL,
          shift_date DATE NOT NULL,
          time_in TEXT NOT NULL,
          time_out TEXT NOT NULL,
          capacity INTEGER NOT NULL DEFAULT 1,
          label TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`, fail);
        db.run(`CREATE TABLE IF NOT EXISTS shift_signups (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          shift_id INTEGER NOT NULL,
          student_id TEXT NOT NULL,
          signed_up_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          attended INTEGER,
          hours_id INTEGER,
          confirmed_by TEXT,
          confirmed_at DATETIME,
          UNIQUE(shift_id, student_id)
        )`, fail);
        db.run("UPDATE students SET lead_type = 'spirit_week' WHERE lead_type = 'events'", (err) => (err ? reject(err) : resolve()));
      });
    })
  }
];

/**
 * Run all pending migrations
 * This is called during database initialization
 */
async function runAllMigrations() {
  const db = getDb();
  
  // First, ensure migrations table exists
  await initMigrationsTable(db);
  
  // Then run each migration that hasn't been applied yet
  for (const migration of migrations) {
    await runMigration(db, migration.name, migration.run);
  }
  
  console.log('✓ All migrations completed');
}

module.exports = {
  runAllMigrations
};
