import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb, schema } from "./db";
import { legacyOwner } from "./tenant";

/**
 * The agent signs every request:
 *   X-NetWatch-Key-Id:    the part of its key before the "." (identifies the account)
 *   X-NetWatch-Timestamp: unix seconds
 *   X-NetWatch-Signature: hex(HMAC-SHA256(key, `${timestamp}.${rawBody}`))
 * Requests older than 5 minutes are rejected to stop replays. Agents without a
 * key id use the server-wide AGENT_API_KEY and report to the first admin's workspace.
 */
export async function verifyAgent(req: Request, rawBody: string): Promise<{ uid: number } | { error: string }> {
  const ts = req.headers.get("x-netwatch-timestamp");
  const sig = req.headers.get("x-netwatch-signature");
  if (!ts || !sig) return { error: "missing signature headers" };
  const age = Math.abs(Date.now() / 1000 - Number(ts));
  if (!Number.isFinite(age) || age > 300) return { error: "stale or invalid timestamp" };

  let key: string | undefined;
  let uid: number | null = null;
  const keyId = req.headers.get("x-netwatch-key-id");
  if (keyId !== null) {
    if (!keyId.trim()) return { error: "unknown agent key — copy a fresh command from Connect agent" };
    const db = await getDb();
    const [u] = await db
      .select({ id: schema.users.id, key: schema.users.agentKey })
      .from(schema.users)
      .where(eq(schema.users.agentKeyId, keyId));
    if (!u?.key) return { error: "unknown agent key — copy a fresh command from Connect agent" };
    key = u.key;
    uid = u.id;
  } else {
    key = process.env.AGENT_API_KEY;
    if (!key) return { error: "this server needs a personal agent key — copy the command from Connect agent" };
  }

  const expected = createHmac("sha256", key).update(`${ts}.${rawBody}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(sig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { error: "bad signature" };
  uid ??= await legacyOwner();
  if (uid == null) return { error: "no account to report to" };
  return { uid };
}
