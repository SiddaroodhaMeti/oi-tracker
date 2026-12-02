-- 001: option-chain snapshots and per-strike quotes (MySQL 8).
-- One row in `snapshots` per distinct NSE data time, one row in `quotes` per strike and side.
-- All DATETIME values are UTC.

CREATE TABLE IF NOT EXISTS snapshots (
  id          INT UNSIGNED   NOT NULL AUTO_INCREMENT,
  symbol      VARCHAR(20)    NOT NULL COMMENT 'e.g. NIFTY',
  expiry      DATE           NOT NULL,
  nse_time    DATETIME       NOT NULL COMMENT 'NSE data time, UTC',
  fetched_at  DATETIME(3)    NOT NULL COMMENT 'our fetch time, UTC',
  underlying  DECIMAL(10, 2) NOT NULL COMMENT 'spot price at nse_time',
  PRIMARY KEY (id),
  UNIQUE KEY uq_snapshots_symbol_expiry_time (symbol, expiry, nse_time)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

CREATE TABLE IF NOT EXISTS quotes (
  snapshot_id    INT UNSIGNED     NOT NULL,
  strike         DECIMAL(10, 2)   NOT NULL,
  side           ENUM ('CE', 'PE') NOT NULL,
  oi             BIGINT           NOT NULL COMMENT 'open interest, contracts',
  chg_oi         BIGINT           NOT NULL COMMENT 'vs previous close, as NSE reports it',
  volume         BIGINT           NOT NULL COMMENT 'cumulative for the day, contracts',
  ltp            DECIMAL(10, 2)   NOT NULL COMMENT 'last traded premium',
  chg            DECIMAL(10, 2)   NOT NULL COMMENT 'premium change vs previous close',
  iv             DECIMAL(7, 2)    NOT NULL COMMENT 'implied volatility, percent',
  bid_price      DECIMAL(10, 2)   NOT NULL,
  bid_qty        BIGINT           NOT NULL,
  ask_price      DECIMAL(10, 2)   NOT NULL,
  ask_qty        BIGINT           NOT NULL,
  total_buy_qty  BIGINT           NOT NULL,
  total_sell_qty BIGINT           NOT NULL,
  PRIMARY KEY (snapshot_id, strike, side),
  CONSTRAINT fk_quotes_snapshot FOREIGN KEY (snapshot_id) REFERENCES snapshots (id) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;
