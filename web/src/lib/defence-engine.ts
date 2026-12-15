import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { getDb, schema } from "./db";
import { getSetting, setSetting } from "./settings";
import {
  AUTO_DEFENCE_TYPES,
  DEFAULT_AUTO_DEFENCE,
  type AutoDefencePolicy,
  type AutoDefenceType,
  type TimedBlockMap,
} from "./defence-policy";

export function normalizePolicy(raw: Partial<AutoDefencePolicy> | null | undefined): AutoDefencePolicy {
  const validSet = new Set<string>(AUTO_DEFENCE_TYPES);
  const types = Array.isArray(raw?.types)
    ? (raw.types.filter((t): t is AutoDefenceType => typeof t === "string" && validSet.has(t)))
    : DEFAULT_AUTO_DEFENCE.types;
  const dur = Number(raw?.durationMinutes);
  const durationMinutes = Number.isFinite(dur) && dur >= 0 && dur <= 10080 ? Math.round(dur) : 15;
  return {
    enabled: Boolean(raw?.enabled),
    durationMinutes,
    types: types.length ? types : DEFAULT_AUTO_DEFENCE.types,
  };
}

export async function getAutoDefencePolicy(uid: number): Promise<AutoDefencePolicy> {
  const raw = await getSetting<AutoDefencePolicy>("auto_defence", uid);
  return normalizePolicy(raw);
}

export async function setTimedBlock(uid: number, ip: string, mac: string | null, durationMinutes: number) {
  const map = (await getSetting<TimedBlockMap>("timed_blocks", uid)) ?? {};
  if (durationMinutes <= 0) {
    if (ip in map) {
      delete map[ip];
      await setSetting("timed_blocks", map, uid);
    }
    return;
  }
  const expiresAt = new Date(Date.now() + durationMinutes * 60_000).toISOString();
  map[ip] = { expiresAt, mac };
  await setSetting("timed_blocks", map, uid);
}

export async function clearTimedBlock(uid: number, ip: string) {
  const map = await getSetting<TimedBlockMap>("timed_blocks", uid);
  if (!map || !(ip in map)) return;
  delete map[ip];
  await setSetting("timed_blocks", map, uid);
}

export async function hasActiveCommand(uid: number, types: string[], target: string | null): Promise<boolean> {
  const db = await getDb();
  const [row] = await db
    .select({ id: schema.actions.id })
    .from(schema.actions)
    .where(
      and(
        eq(schema.actions.userId, uid),
        inArray(schema.actions.type, types),
        target === null ? isNull(schema.actions.target) : eq(schema.actions.target, target),
        inArray(schema.actions.status, ["pending", "running"]),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/**
 * Checks expired timed quarantine rules and queues automatic `unblock` actions.
 * When `uid` is omitted, checks every workspace that has `timed_blocks`.
 */
export async function expireTimedBlocks(uid?: number): Promise<number> {
  const db = await getDb();
  const rows = await db
    .select({ userId: schema.settings.userId, value: schema.settings.value })
    .from(schema.settings)
    .where(
      uid !== undefined
        ? and(eq(schema.settings.userId, uid), eq(schema.settings.key, "timed_blocks"))
        : eq(schema.settings.key, "timed_blocks"),
    );

  let queued = 0;
  const now = Date.now();
  for (const row of rows) {
    const map = (row.value as TimedBlockMap | null) ?? {};
    const ips = Object.keys(map);
    if (!ips.length) continue;

    let changed = false;
    const next: TimedBlockMap = { ...map };
    for (const ip of ips) {
      const entry = map[ip];
      const exp = entry?.expiresAt ? Date.parse(entry.expiresAt) : NaN;
      if (!Number.isFinite(exp) || exp > now) continue;

      delete next[ip];
      changed = true;
      const alreadyUnblocking = await hasActiveCommand(row.userId, ["unblock"], ip);
      if (!alreadyUnblocking) {
        await db.insert(schema.actions).values({
          userId: row.userId,
          type: "unblock",
          target: ip,
          params: { ...(entry.mac ? { mac: entry.mac } : {}), auto: true, expired: true },
          createdBy: "auto-defence",
        });
        queued++;
      }
    }
    if (changed) {
      await setSetting("timed_blocks", next, row.userId);
    }
  }
  return queued;
}

export function isPrivateBlockableIpv4(ip: string | null | undefined): ip is string {
  if (!ip) return false;
  const parts = ip.split(".");
  if (parts.length !== 4 || parts.some((p) => !/^\d{1,3}$/.test(p) || Number(p) > 255)) return false;
  const first = Number(parts[0]);
  return first !== 0 && first !== 127 && first < 224 && ip !== "255.255.255.255";
}
