import { createApp } from './app.ts';
import { defaultConfig as cfg } from './config/index.ts';
import { openDatabase } from './db/connection.ts';
import { MySqlJournalRepository } from './repositories/mysql-journal.repository.ts';
import { MySqlSnapshotRepository } from './repositories/mysql-snapshot.repository.ts';
import { JournalService } from './services/journal.service.ts';
import { MarketChartService } from './services/market-chart.service.ts';
import { NseClient } from './services/nse-client.service.ts';
import { createLogger, log } from './utils/logger.ts';

/**
 * Local API (127.0.0.1 only) over the snapshot database, plus the paper-trade journal.
 * Runs alongside the collector (a separate process writing to the same MySQL database).
 */
async function main(): Promise<void> {
  const pool = await openDatabase(cfg.mysql);
  const snapshots = new MySqlSnapshotRepository(pool);
  const app = createApp({
    cfg,
    snapshots,
    charts: new MarketChartService(new NseClient({ baseUrl: cfg.baseUrl, log: createLogger('nse') })),
    journal: new JournalService(snapshots, new MySqlJournalRepository(pool), cfg),
  });

  const server = app.listen(cfg.apiPort, cfg.apiHost, () => {
    log(`API listening on http://${cfg.apiHost}:${cfg.apiPort}/api (MySQL database ${cfg.mysql.database})`);
  });

  const shutdown = () => {
    log('stopping API');
    server.close(() => {
      void pool.end().finally(() => process.exit(0));
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err: Error) => {
  console.error(`Error: ${err.message}`);
  process.exitCode = 1;
});
