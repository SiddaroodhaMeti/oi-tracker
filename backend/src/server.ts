import { createApp } from './app.ts';
import { defaultConfig as cfg } from './config/index.ts';
import { openDatabase } from './db/connection.ts';
import { MySqlSnapshotRepository } from './repositories/mysql-snapshot.repository.ts';
import { MarketChartService } from './services/market-chart.service.ts';
import { NseClient } from './services/nse-client.service.ts';
import { createLogger, log } from './utils/logger.ts';

/**
 * Local read-only API over the snapshot database. Runs alongside the
 * collector (a separate process writing to the same MySQL database).
 */
async function main(): Promise<void> {
  const pool = await openDatabase(cfg.mysql);
  const charts = new MarketChartService(new NseClient({ baseUrl: cfg.baseUrl, log: createLogger('nse') }));
  const app = createApp(new MySqlSnapshotRepository(pool), cfg, charts);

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
