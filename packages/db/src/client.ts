import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

export type Db = ReturnType<typeof createDb>;

export function createDb(connectionString?: string) {
  const url =
    connectionString ??
    process.env.DATABASE_URL ??
    'postgres://localhost:5432/arb';
  const sql = postgres(url, { max: 10 });
  return drizzle(sql, { schema });
}
