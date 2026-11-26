import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * The agent signs every request:
 *   X-NetWatch-Timestamp: unix seconds
 *   X-NetWatch-Signature: hex(HMAC-SHA256(AGENT_API_KEY, `${timestamp}.${rawBody}`))
 * Requests older than 5 minutes are rejected to stop replays.
 */
export function verifyAgent(req: Request, rawBody: string): string | null {
  const key = process.env.AGENT_API_KEY;
  if (!key) return "AGENT_API_KEY is not configured on the server";
  const ts = req.headers.get("x-netwatch-timestamp");
  const sig = req.headers.get("x-netwatch-signature");
  if (!ts || !sig) return "missing signature headers";
  const age = Math.abs(Date.now() / 1000 - Number(ts));
  if (!Number.isFinite(age) || age > 300) return "stale or invalid timestamp";
  const expected = createHmac("sha256", key).update(`${ts}.${rawBody}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(sig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return "bad signature";
  return null;
}
