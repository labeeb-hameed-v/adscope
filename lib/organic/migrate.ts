import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { getDb } from '@/lib/db';

const globalForMigrate = globalThis as unknown as { __organicMigrated?: Promise<void> };

/** Applies db/organic.sql once per process (idempotent SQL); the promise is cached, a failure is retried next call. */
export function ensureOrganicSchema(): Promise<void> {
  if (!globalForMigrate.__organicMigrated) {
    globalForMigrate.__organicMigrated = (async () => {
      const file = await readFile(path.join(process.cwd(), 'db', 'organic.sql'), 'utf8');
      await getDb().unsafe(file);
    })().catch((err) => {
      globalForMigrate.__organicMigrated = undefined;
      throw err;
    });
  }
  return globalForMigrate.__organicMigrated;
}
