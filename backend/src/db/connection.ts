import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql, { type Pool, type RowDataPacket } from 'mysql2/promise';
import type { MySqlConfig } from '../config/index.ts';

const DDL_DIR = join(dirname(fileURLToPath(import.meta.url)), 'ddl');

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

/**
 * How to secure the login. MySQL 8's default auth (caching_sha2_password) needs
 * either TLS or the server's RSA key. With a CA file we use verified TLS.
 * Without one we allow fetching the key, but only on loopback, where there is
 * no network path for anyone to tamper with it.
 */
function securityOptions(cfg: MySqlConfig) {
  if (cfg.sslCaPath) return { ssl: { ca: readFileSync(cfg.sslCaPath, 'utf8') } };
  if (LOOPBACK_HOSTS.has(cfg.host)) return { allowPublicKeyRetrieval: true };
  throw new Error(`MySQL host ${cfg.host} is not local: set MYSQL_SSL_CA to the server's CA certificate to connect over TLS.`);
}

/**
 * Connection settings shared by the app and the migrator:
 * - dateStrings: DATE/DATETIME come back as plain strings, so no local-timezone surprises
 * - decimalNumbers: DECIMAL columns come back as numbers, not strings
 */
const baseOptions = (cfg: MySqlConfig) => ({
  host: cfg.host,
  port: cfg.port,
  user: cfg.user,
  password: cfg.password,
  database: cfg.database,
  timezone: 'Z',
  dateStrings: true,
  decimalNumbers: true,
  ...securityOptions(cfg),
});

/** Open a connection pool and apply any pending DDL scripts. */
export async function openDatabase(cfg: MySqlConfig): Promise<Pool> {
  if (!cfg.password) {
    throw new Error('MYSQL_PASSWORD is not set. Copy backend/.env.example to backend/.env and fill it in.');
  }
  await applyMigrations(cfg);
  return mysql.createPool({ ...baseOptions(cfg), connectionLimit: 5 });
}

/**
 * Run the scripts in ./ddl that have not run yet, in file-name order, and record
 * each one in schema_migrations. MySQL commits DDL immediately, so the scripts
 * are written to be safe to re-run (CREATE ... IF NOT EXISTS).
 */
export async function applyMigrations(cfg: MySqlConfig): Promise<string[]> {
  const conn = await mysql.createConnection({ ...baseOptions(cfg), multipleStatements: true });
  try {
    await conn.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name       VARCHAR(255) NOT NULL PRIMARY KEY,
      applied_at DATETIME(3)  NOT NULL
    ) ENGINE = InnoDB`);
    const [rows] = await conn.query<RowDataPacket[]>('SELECT name FROM schema_migrations');
    const applied = new Set(rows.map((r) => r.name as string));
    const pending = readdirSync(DDL_DIR)
      .filter((f) => f.endsWith('.sql') && !applied.has(f))
      .sort();

    for (const file of pending) {
      try {
        await conn.query(readFileSync(join(DDL_DIR, file), 'utf8'));
      } catch (err) {
        throw new Error(`Migration ${file} failed: ${(err as Error).message}`);
      }
      await conn.query('INSERT INTO schema_migrations (name, applied_at) VALUES (?, UTC_TIMESTAMP(3))', [file]);
    }
    return pending;
  } finally {
    await conn.end();
  }
}
