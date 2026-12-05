import { readFile } from 'node:fs/promises';
import pg from 'pg';

const connectionString = process.env.NETLIFY_DB_URL || process.env.DATABASE_URL;
if (!connectionString) throw new Error('Configurez NETLIFY_DB_URL ou DATABASE_URL.');
const client = new pg.Client({ connectionString });
await client.connect();
try {
  await client.query(await readFile(new URL('migrations/001-bookings.sql', import.meta.url), 'utf8'));
  console.log('Migration des réservations appliquée.');
} finally {
  await client.end();
}
