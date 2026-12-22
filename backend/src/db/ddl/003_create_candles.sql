-- 003: 1-minute candles for backtesting, saved once a day after the close (npm run save-day).
-- candle_time is the candle's start, in UTC. Built from NSE's chart feed, which samples the price
-- about every 10 seconds and carries no volume.

CREATE TABLE IF NOT EXISTS index_candles (
  symbol      VARCHAR(20)    NOT NULL COMMENT 'e.g. NIFTY',
  candle_time DATETIME       NOT NULL,
  open        DECIMAL(10, 2) NOT NULL,
  high        DECIMAL(10, 2) NOT NULL,
  low         DECIMAL(10, 2) NOT NULL,
  close       DECIMAL(10, 2) NOT NULL,
  PRIMARY KEY (symbol, candle_time)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

CREATE TABLE IF NOT EXISTS option_candles (
  symbol      VARCHAR(20)       NOT NULL,
  expiry      DATE              NOT NULL,
  strike      DECIMAL(10, 2)    NOT NULL,
  side        ENUM ('CE', 'PE') NOT NULL,
  candle_time DATETIME          NOT NULL,
  open        DECIMAL(10, 2)    NOT NULL COMMENT 'premium',
  high        DECIMAL(10, 2)    NOT NULL,
  low         DECIMAL(10, 2)    NOT NULL,
  close       DECIMAL(10, 2)    NOT NULL,
  PRIMARY KEY (symbol, expiry, strike, side, candle_time),
  KEY idx_option_candles_time (candle_time)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;
