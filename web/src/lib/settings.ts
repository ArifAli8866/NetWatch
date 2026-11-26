import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema } from "./db";

export async function getSetting<T>(key: string): Promise<T | null> {
  const db = await getDb();
  const [row] = await db.select().from(schema.settings).where(eq(schema.settings.key, key));
  return (row?.value as T) ?? null;
}

export async function setSetting(key: string, value: unknown) {
  const db = await getDb();
  await db
    .insert(schema.settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value } });
}

export type AgentInfo = {
  hostname?: string;
  iface?: string;
  subnet?: string;
  gateway_ip?: string;
  version?: string;
  mode?: string;
  lastSeen: string;
};
