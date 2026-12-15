# NetWatch Web

The Next.js 16 dashboard, Auth.js session handling, Drizzle ORM database layer, and signed agent ingest API for NetWatch.

## Local development

```bash
npm install
cp .env.example .env.local
# Populate AUTH_SECRET and AGENT_API_KEY in .env.local
npm run dev
```

When `DATABASE_URL` is unset, NetWatch automatically runs against an embedded local PostgreSQL instance (PGlite) stored in `.data/pglite` and creates all tables + workspaces on first start. Set `DATABASE_URL` to connect to Neon PostgreSQL in production.

## Checks & build

```bash
npx eslint src tests --max-warnings=0
npx next typegen
npx tsc --noEmit
npm test
npm run build
```
