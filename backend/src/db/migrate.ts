import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { pool } from '../config/db';

dotenv.config();

async function migrate() {
  const sqlPath = path.resolve(process.cwd(), 'db/migration_v2.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');
  await pool.query(sql);
  console.log('[OK] ReplayForge DB migration v2 applied.');
  await pool.end();
}

migrate().catch(async (err) => {
  console.error('[ERR] Migration failed:', err instanceof Error ? err.message : err);
  await pool.end().catch(() => {});
  process.exit(1);
});