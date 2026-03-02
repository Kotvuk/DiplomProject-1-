/**
 * PostgreSQL Database Configuration
 * 
 * Uses node-postgres (pg) for PostgreSQL connection
 * Connection string from environment variable DATABASE_URL
 */

const { Pool } = require('pg');

// Database connection configuration
const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 
    'postgresql://neondb_owner:npg_A9iKdlR1umHq@ep-dawn-mountain-a1zdmuwp-pooler.ap-southeast-1.aws.neon.tech/1?sslmode=require&channel_binding=require',
  ssl: {
    rejectUnauthorized: false // Required for Neon.tech
  },
  max: 20, // Maximum number of clients in the pool
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

// Handle pool errors
pool.on('error', (err, client) => {
  console.error('Unexpected error on idle client', err);
});

// ============================================================================
// QUERY HELPERS
// ============================================================================

/**
 * Execute a query with parameters
 * @param {string} text - SQL query
 * @param {Array} params - Query parameters
 * @returns {Promise<{rows: Array, rowCount: number}>}
 */
async function query(text, params = []) {
  const start = Date.now();
  const result = await pool.query(text, params);
  const duration = Date.now() - start;
  
  if (process.env.NODE_ENV === 'development' && duration > 100) {
    console.log(`[DB] Slow query (${duration}ms):`, text.slice(0, 100));
  }
  
  return result;
}

/**
 * Get a single row
 * @param {string} text - SQL query
 * @param {Array} params - Query parameters
 * @returns {Promise<Object|null>}
 */
async function getOne(text, params = []) {
  const result = await query(text, params);
  return result.rows[0] || null;
}

/**
 * Get multiple rows
 * @param {string} text - SQL query
 * @param {Array} params - Query parameters
 * @returns {Promise<Array>}
 */
async function getMany(text, params = []) {
  const result = await query(text, params);
  return result.rows;
}

/**
 * Insert a row and return the inserted row
 * @param {string} table - Table name
 * @param {Object} data - Column-value pairs
 * @returns {Promise<Object>}
 */
async function insert(table, data) {
  const columns = Object.keys(data);
  const values = Object.values(data);
  const placeholders = values.map((_, i) => `$${i + 1}`).join(', ');
  
  const text = `
    INSERT INTO ${table} (${columns.join(', ')})
    VALUES (${placeholders})
    RETURNING *
  `;
  
  const result = await query(text, values);
  return result.rows[0];
}

/**
 * Update rows and return updated rows
 * @param {string} table - Table name
 * @param {Object} data - Column-value pairs to update
 * @param {string} whereClause - WHERE clause (without WHERE keyword)
 * @param {Array} whereParams - WHERE clause parameters
 * @returns {Promise<Array>}
 */
async function update(table, data, whereClause, whereParams = []) {
  const columns = Object.keys(data);
  const values = Object.values(data);
  
  const setClause = columns.map((col, i) => `${col} = $${i + 1}`).join(', ');
  const whereIndex = values.length + 1;
  const whereParamsIndexed = whereParams.map((p, i) => `$${whereIndex + i}`);
  
  const text = `
    UPDATE ${table}
    SET ${setClause}
    WHERE ${whereClause}
    RETURNING *
  `;
  
  const result = await query(text, [...values, ...whereParams]);
  return result.rows;
}

/**
 * Delete rows
 * @param {string} table - Table name
 * @param {string} whereClause - WHERE clause (without WHERE keyword)
 * @param {Array} whereParams - WHERE clause parameters
 * @returns {Promise<number>} Number of deleted rows
 */
async function deleteRows(table, whereClause, whereParams = []) {
  const text = `DELETE FROM ${table} WHERE ${whereClause}`;
  const result = await query(text, whereParams);
  return result.rowCount;
}

// ============================================================================
// TRANSACTION SUPPORT
// ============================================================================

/**
 * Execute a transaction
 * @param {Function} callback - Async function that receives a client
 * @returns {Promise<any>}
 */
async function transaction(callback) {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    const result = await callback({
      query: async (text, params) => client.query(text, params),
      getOne: async (text, params) => {
        const result = await client.query(text, params);
        return result.rows[0] || null;
      },
      getMany: async (text, params) => {
        const result = await client.query(text, params);
        return result.rows;
      }
    });
    
    await client.query('COMMIT');
    return result;
    
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// ============================================================================
// DATABASE INITIALIZATION
// ============================================================================

async function initializeDatabase() {
  console.log('[DB] Initializing PostgreSQL database...');
  
  try {
    // Create tables
    await query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        email TEXT UNIQUE,
        name TEXT,
        password_hash TEXT,
        plan TEXT DEFAULT 'Free',
        is_admin INTEGER DEFAULT 0,
        two_factor_enabled INTEGER DEFAULT 0,
        two_factor_secret TEXT,
        two_factor_backup_codes TEXT,
        two_factor_verified_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await query(`
      CREATE TABLE IF NOT EXISTS signals (
        id SERIAL PRIMARY KEY,
        pair TEXT,
        type TEXT,
        entry REAL,
        tp REAL,
        sl REAL,
        reason TEXT,
        accuracy REAL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await query(`
      CREATE TABLE IF NOT EXISTS settings (
        id SERIAL PRIMARY KEY,
        key TEXT UNIQUE,
        value TEXT
      )
    `);

    await query(`
      CREATE TABLE IF NOT EXISTS trades (
        id SERIAL PRIMARY KEY,
        pair TEXT NOT NULL,
        direction TEXT NOT NULL,
        quantity REAL NOT NULL,
        entry_price REAL NOT NULL,
        entry_amount REAL,
        tp REAL,
        sl REAL,
        close_price REAL,
        pnl REAL,
        status TEXT DEFAULT 'open',
        user_id INTEGER REFERENCES users(id),
        opened_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        closed_at TIMESTAMP,
        metadata JSONB DEFAULT '{}'
      )
    `);

    // Add metadata column if missing (for existing databases)
    await query(`
      ALTER TABLE trades ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'
    `).catch(() => {});

    await query(`
      CREATE TABLE IF NOT EXISTS alerts (
        id SERIAL PRIMARY KEY,
        pair TEXT NOT NULL,
        condition TEXT NOT NULL,
        value REAL NOT NULL,
        message TEXT,
        status TEXT DEFAULT 'active',
        user_id INTEGER REFERENCES users(id),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        triggered_at TIMESTAMP
      )
    `);

    await query(`
      CREATE TABLE IF NOT EXISTS watchlist (
        id SERIAL PRIMARY KEY,
        pair TEXT NOT NULL,
        user_id INTEGER REFERENCES users(id),
        added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(pair, user_id)
      )
    `);

    await query(`
      CREATE TABLE IF NOT EXISTS drawings (
        id SERIAL PRIMARY KEY,
        pair TEXT,
        data TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    await query(`
      CREATE TABLE IF NOT EXISTS signal_results (
        id SERIAL PRIMARY KEY,
        signal_id INTEGER,
        pair TEXT NOT NULL,
        direction TEXT,
        entry_price REAL,
        tp_price REAL,
        sl_price REAL,
        actual_price REAL,
        result TEXT DEFAULT 'pending',
        confidence REAL,
        coin_score INTEGER,
        accuracy_score REAL,
        ai_analysis TEXT,
        ai_reflection TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        resolved_at TIMESTAMP
      )
    `);

    // Backtest results table
    await query(`
      CREATE TABLE IF NOT EXISTS backtest_results (
        id TEXT PRIMARY KEY,
        user_id INTEGER REFERENCES users(id),
        symbol TEXT NOT NULL,
        interval TEXT NOT NULL,
        days INTEGER,
        strategy TEXT NOT NULL,
        strategy_name TEXT,
        capital REAL,
        leverage REAL DEFAULT 1,
        signals_count INTEGER DEFAULT 0,
        trades_count INTEGER DEFAULT 0,
        metrics JSONB,
        trades JSONB,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // AI Trading Bots table
    await query(`
      CREATE TABLE IF NOT EXISTS trading_bots (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id),
        name TEXT NOT NULL,
        symbol TEXT NOT NULL,
        strategy TEXT NOT NULL,
        params JSONB,
        capital REAL DEFAULT 5000,
        leverage REAL DEFAULT 1,
        status TEXT DEFAULT 'stopped',
        total_trades INTEGER DEFAULT 0,
        win_rate REAL DEFAULT 0,
        roi REAL DEFAULT 0,
        last_run TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Sentiment History table (Phase 3)
    await query(`
      CREATE TABLE IF NOT EXISTS sentiment_history (
        id SERIAL PRIMARY KEY,
        symbol TEXT NOT NULL,
        score INTEGER,
        label TEXT,
        fear_greed_index INTEGER,
        source TEXT,
        data JSONB,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Analytics Snapshots table (Phase 3)
    await query(`
      CREATE TABLE IF NOT EXISTS analytics_snapshots (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id),
        type TEXT NOT NULL,
        metrics JSONB,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Push Subscriptions table (Phase 3 PWA)
    await query(`
      CREATE TABLE IF NOT EXISTS push_subscriptions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id),
        endpoint TEXT UNIQUE NOT NULL,
        p256dh TEXT,
        auth TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Create indexes
    await query(`CREATE INDEX IF NOT EXISTS idx_users_email ON users(email)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_trades_user_id ON trades(user_id)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_alerts_user_id ON alerts(user_id)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_watchlist_user_id ON watchlist(user_id)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_signal_results_created_at ON signal_results(created_at)`);

    // Insert default plans
    const plans = {
      Free: { name: 'Free', price: 'бесплатно', indicators: 3, aiAnalyses: 5, charts: true, pairs: 3, signals: 5, refreshRate: 30 },
      Pro: { name: 'Pro', price: '$29/мес', indicators: 'все', aiAnalyses: 50, charts: true, pairs: 10, signals: 50, refreshRate: 10, alerts: true, whyButton: true, whale: true },
      Premium: { name: 'Premium', price: '$99/мес', indicators: 'все', aiAnalyses: -1, charts: true, pairs: 10, signals: -1, refreshRate: 5, alerts: true, whale: true, ai: true, realtimeAI: true, prioritySupport: true }
    };

    for (const [k, v] of Object.entries(plans)) {
      await query(
        `INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = $2`,
        [`plan_${k}`, JSON.stringify(v)]
      );
    }

    // Make first user admin if no admin exists
    const adminResult = await getOne('SELECT COUNT(*) as count FROM users WHERE is_admin = 1');
    if (parseInt(adminResult.count) === 0) {
      const firstUser = await getOne('SELECT id FROM users ORDER BY created_at ASC LIMIT 1');
      if (firstUser) {
        await query('UPDATE users SET is_admin = 1 WHERE id = $1', [firstUser.id]);
        console.log(`👑 Made user #${firstUser.id} an admin (first registered user)`);
      }
    }

    console.log('[DB] PostgreSQL database initialized successfully');
    
  } catch (error) {
    console.error('[DB] Error initializing database:', error);
    throw error;
  }
}

// Initialize on startup
initializeDatabase().catch(console.error);

// ============================================================================
// EXPORTS
// ============================================================================

module.exports = {
  // Core query functions
  query,
  getOne,
  getMany,
  insert,
  update,
  deleteRows,
  transaction,
  
  // Pool for direct access
  pool,
  
  // Initialize function
  initializeDatabase
};
