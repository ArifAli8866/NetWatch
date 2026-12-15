import "server-only";
import { drizzle as drizzleNeon } from "drizzle-orm/neon-http";
import { neon } from "@neondatabase/serverless";
import { sql } from "drizzle-orm";
import bcrypt from "bcryptjs";
import * as schema from "./schema";
import { MIGRATION } from "./migration";

export type DB = ReturnType<typeof drizzleNeon<typeof schema>>;

type G = typeof globalThis & { __netwatchDb?: Promise<DB> };
const g = globalThis as G;

async function create(): Promise<DB> {
  let db: DB;
  if (process.env.DATABASE_URL) {
    // Production: Neon serverless PostgreSQL over HTTPS.
    db = drizzleNeon(neon(process.env.DATABASE_URL), { schema });
  } else {
    // Local development: embedded PostgreSQL (PGlite) stored in ./.data
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle } = await import("drizzle-orm/pglite");
    const { mkdirSync } = await import("node:fs");
    const dir = process.env.PGLITE_DIR ?? ".data/pglite";
    mkdirSync(dir, { recursive: true });
    const client = new PGlite(dir);
    db = drizzle(client, { schema }) as unknown as DB;
  }
  await bootstrap(db);
  return db;
}

async function bootstrap(db: DB) {
  const res = await db.execute(sql`select to_regclass('public.users') as t`);
  const exists = (res.rows[0] as { t: string | null } | undefined)?.t;
  if (!exists) {
    for (const stmt of MIGRATION) await db.execute(sql.raw(stmt));
  }
  await upgradeToWorkspaces(db);
  const count = await db.select({ n: sql<number>`count(*)::int` }).from(schema.users);
  if ((count[0]?.n ?? 0) === 0) {
    const adminEmail = (process.env.ADMIN_EMAIL ?? "admin@netwatch.local").trim().toLowerCase();
    const adminPass = process.env.ADMIN_PASSWORD ?? "netwatch123";
    await db.insert(schema.users).values([
      { name: "Administrator", email: adminEmail, passwordHash: await bcrypt.hash(adminPass, 10), role: "admin" },
    ]);
  }
}

/**
 * v2: one private workspace per account. Adds user_id to every data table and a
 * personal agent key to users. Existing rows go to the oldest administrator.
 * Every statement is idempotent; users.agent_key is added last as the marker.
 */
async function upgradeToWorkspaces(db: DB) {
  const res = await db.execute(
    sql`select 1 from information_schema.columns where table_schema = current_schema() and table_name = 'users' and column_name = 'agent_key'`,
  );
  if (res.rows.length) return;
  const owner = sql.raw(
    `coalesce((select min(id) from users where role = 'admin'), (select min(id) from users), 0)`,
  );
  for (const t of ["devices", "latency_samples", "bandwidth_samples", "protocol_samples", "alerts", "actions"]) {
    await db.execute(sql.raw(`alter table ${t} add column if not exists user_id integer`));
    await db.execute(sql`update ${sql.raw(t)} set user_id = ${owner} where user_id is null`);
    await db.execute(sql.raw(`create index if not exists ${t}_user_id on ${t} (user_id)`));
  }
  await db.execute(sql.raw(`create index if not exists latency_user_ts on latency_samples (user_id, ts)`));
  await db.execute(sql.raw(`create index if not exists bandwidth_user_ts on bandwidth_samples (user_id, ts)`));
  await db.execute(sql.raw(`create index if not exists alerts_user_ts on alerts (user_id, ts)`));
  await db.execute(sql.raw(`alter table devices drop constraint if exists devices_mac_unique`));
  await db.execute(sql.raw(`create unique index if not exists devices_user_mac on devices (user_id, mac)`));
  await db.execute(sql.raw(`alter table settings add column if not exists user_id integer not null default 0`));
  await db.execute(sql`update settings set user_id = ${owner} where user_id = 0 and key <> 'last_rollup'`);
  await db.execute(sql.raw(`alter table settings drop constraint if exists settings_pkey`));
  await db.execute(sql.raw(`alter table settings add primary key (user_id, key)`));
  await db.execute(sql.raw(`alter table users add column if not exists agent_key_id text unique`));
  await db.execute(sql.raw(`alter table users add column if not exists agent_key text`));
}

export function getDb(): Promise<DB> {
  if (!g.__netwatchDb) {
    g.__netwatchDb = create().catch((e) => {
      g.__netwatchDb = undefined;
      throw e;
    });
  }
  return g.__netwatchDb;
}

export { schema };
