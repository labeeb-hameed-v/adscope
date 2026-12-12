import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { getDb } from '@/lib/db';

const g = globalThis as unknown as { __schemaReady?: Promise<void> };

/** Applies db/schema.sql once per process (idempotent); retried on the next call if it fails. */
export function ensureSchema(): Promise<void> {
  if (!g.__schemaReady) {
    g.__schemaReady = (async () => {
      const file = await readFile(path.join(process.cwd(), 'db', 'schema.sql'), 'utf8');
      await getDb().unsafe(file);
    })().catch((err) => {
      g.__schemaReady = undefined;
      throw err;
    });
  }
  return g.__schemaReady;
}
