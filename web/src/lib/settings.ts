import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "./db";

/** Per-workspace settings. uid 0 holds server-wide values. */
export async function getSetting<T>(key: string, uid: number): Promise<T | null> {
  const db = await getDb();
  const [row] = await db
    .select()
    .from(schema.settings)
    .where(and(eq(schema.settings.userId, uid), eq(schema.settings.key, key)));
  return (row?.value as T) ?? null;
}

export async function setSetting(key: string, value: unknown, uid: number) {
  const db = await getDb();
  await db
    .insert(schema.settings)
    .values({ userId: uid, key, value })
    .onConflictDoUpdate({ target: [schema.settings.userId, schema.settings.key], set: { value } });
}

export type AgentInfo = {
  hostname?: string;
  iface?: string;
  subnet?: string;
  gateway_ip?: string;
  ip?: string | null;
  version?: string;
  mode?: string;
  lastSeen: string;
};
