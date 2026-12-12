import postgres from 'postgres';

type Sql = ReturnType<typeof postgres>;

const globalForDb = globalThis as unknown as { __adscopeSql?: Sql };

/** Lazy singleton so importing this module never touches the DB (e.g. during `next build`). */
export function getDb(): Sql {
  if (!globalForDb.__adscopeSql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is not set');
    const local = /@(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(url);
    globalForDb.__adscopeSql = postgres(url, {
      ssl: local ? false : 'require',
      max: 3,
      prepare: false, // Neon pooler (pgbouncer) compatibility
      idle_timeout: 20,
      onnotice: () => {},
    });
  }
  return globalForDb.__adscopeSql;
}
