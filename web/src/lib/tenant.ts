import "server-only";
import { cache } from "react";
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { requireUser } from "./session";
import { getDb, schema } from "./db";

/**
 * The signed-in account's id. Every account is its own private workspace:
 * its own agent, devices, alerts and defence commands, with full control.
 */
export const currentUid = cache(async (): Promise<number> => Number((await requireUser()).id));

/** Personal agent key, created on first use. Format: "<keyId>.<secret>". */
export async function getAgentKey(uid: number): Promise<string> {
  const db = await getDb();
  const [u] = await db.select({ key: schema.users.agentKey }).from(schema.users).where(eq(schema.users.id, uid));
  if (u?.key) return u.key;
  return rotateAgentKey(uid);
}

export async function rotateAgentKey(uid: number): Promise<string> {
  const db = await getDb();
  const id = `nw${randomBytes(6).toString("hex")}`;
  const key = `${id}.${randomBytes(24).toString("hex")}`;
  await db.update(schema.users).set({ agentKeyId: id, agentKey: key }).where(eq(schema.users.id, uid));
  return key;
}

/** Workspace that receives data from agents using the legacy shared AGENT_API_KEY. */
export async function legacyOwner(): Promise<number | null> {
  const db = await getDb();
  const rows = await db.select({ id: schema.users.id, role: schema.users.role }).from(schema.users).orderBy(schema.users.id);
  return (rows.find((r) => r.role === "admin") ?? rows[0])?.id ?? null;
}
