-- 002: paper-trade journal. Hypothetical trades logged from the dashboard, with the signals
-- seen at entry, and their outcome worked out later from the collected snapshots.
-- All DATETIME values are UTC.

CREATE TABLE IF NOT EXISTS paper_trades (
  id              INT UNSIGNED      NOT NULL AUTO_INCREMENT,
  created_at      DATETIME(3)       NOT NULL COMMENT 'when the trade was logged; outcome tracking starts here',
  symbol          VARCHAR(20)       NOT NULL,
  expiry          DATE              NOT NULL COMMENT 'option expiry the context and option leg come from',
  direction       ENUM ('bullish', 'bearish') NOT NULL,
  entry_time      DATETIME          NOT NULL COMMENT 'NSE time of the snapshot used for entry',
  entry_spot      DECIMAL(10, 2)    NOT NULL,
  target          DECIMAL(10, 2)    NOT NULL COMMENT 'spot level that counts as a win',
  stop            DECIMAL(10, 2)    NOT NULL COMMENT 'spot level that proves the idea wrong',
  horizon_minutes SMALLINT UNSIGNED NOT NULL COMMENT 'trade is closed at this point if neither level is hit',
  reason          VARCHAR(500)      NOT NULL DEFAULT '',
  option_side     ENUM ('CE', 'PE') NULL COMMENT 'optional option leg, tracked by premium',
  option_strike   DECIMAL(10, 2)    NULL,
  entry_premium   DECIMAL(10, 2)    NULL,
  context         JSON              NOT NULL COMMENT 'momentum, levels, ranges, IV, straddle, PCR at entry',
  status          ENUM ('open', 'target', 'stop', 'expired') NOT NULL DEFAULT 'open',
  exit_time       DATETIME          NULL,
  exit_spot       DECIMAL(10, 2)    NULL,
  exit_premium    DECIMAL(10, 2)    NULL,
  mfe             DECIMAL(10, 2)    NULL COMMENT 'max favourable excursion, points',
  mae             DECIMAL(10, 2)    NULL COMMENT 'max adverse excursion, points',
  PRIMARY KEY (id),
  KEY idx_paper_trades_created (created_at)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;
