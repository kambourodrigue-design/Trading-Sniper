-- Nouvelle table d'apprentissage adaptatif basée sur les résultats du moteur Origin.
-- L'ancienne table v2_adaptive_insights et les historiques Shadow sont conservés.
CREATE TABLE IF NOT EXISTS origin_adaptive_insights (
  id TEXT PRIMARY KEY NOT NULL,
  symbol TEXT NOT NULL,
  strategy TEXT NOT NULL,
  status TEXT NOT NULL,
  trade_count INTEGER NOT NULL DEFAULT 0,
  total_trades INTEGER NOT NULL DEFAULT 0,
  train_trades INTEGER NOT NULL DEFAULT 0,
  holdout_trades INTEGER NOT NULL DEFAULT 0,
  train_avg_r REAL,
  holdout_avg_r REAL,
  recommendation TEXT,
  updated_at INTEGER NOT NULL,
  UNIQUE(symbol, strategy)
);
