/** @type {import('next').NextConfig} */
const nextConfig = {
  images: { unoptimized: true },
  // db/organic.sql is read at runtime by lib/organic/migrate.ts
  outputFileTracingIncludes: { '/**': ['./db/organic.sql', './db/schema.sql'] },
};
export default nextConfig;
