import { Pool } from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const useSsl =
  process.env.DATABASE_SSL === 'true' ||
  /sslmode=require/i.test(process.env.DATABASE_URL ?? '');

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: useSsl ? { rejectUnauthorized: false } : undefined,
});

pool.on('error', (err) => {
  console.error('Unexpected PostgreSQL client error:', err);
  process.exit(-1);
});