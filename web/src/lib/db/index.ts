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
  const count = await db.select({ n: sql<number>`count(*)::int` }).from(schema.users);
  if ((count[0]?.n ?? 0) === 0) {
    const adminEmail = process.env.ADMIN_EMAIL ?? "admin@netwatch.local";
    const adminPass = process.env.ADMIN_PASSWORD ?? "netwatch123";
    await db.insert(schema.users).values([
      { name: "Administrator", email: adminEmail, passwordHash: await bcrypt.hash(adminPass, 10), role: "admin" },
      { name: "Viewer", email: "viewer@netwatch.local", passwordHash: await bcrypt.hash(process.env.VIEWER_PASSWORD ?? "viewer123", 10), role: "viewer" },
    ]);
  }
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
