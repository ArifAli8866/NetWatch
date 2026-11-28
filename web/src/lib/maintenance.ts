import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "./db";
import { getSetting, setSetting } from "./settings";

/**
 * Keeps the free database tier small: raw samples older than 24 hours are
 * summarised into one row per hour (rollup = true) and the raw rows deleted.
 */
export async function rollup() {
  const db = await getDb();
  await db.execute(sql`
    with old as (
      delete from latency_samples
      where rollup = false and ts < date_trunc('hour', now() - interval '24 hours')
      returning *
    )
    insert into latency_samples (user_id, device_id, target, ts, rtt_min, rtt_avg, rtt_max, jitter, loss, rollup)
    select user_id, device_id, target, date_trunc('hour', ts), min(rtt_min), avg(rtt_avg), max(rtt_max), avg(jitter), avg(loss), true
    from old group by user_id, device_id, target, date_trunc('hour', ts)`);
  await db.execute(sql`
    with old as (
      delete from bandwidth_samples
      where rollup = false and ts < date_trunc('hour', now() - interval '24 hours')
      returning *
    )
    insert into bandwidth_samples (user_id, device_id, iface, ts, bytes_in, bytes_out, interval_s, rollup)
    select user_id, device_id, iface, date_trunc('hour', ts), sum(bytes_in), sum(bytes_out), sum(interval_s), true
    from old group by user_id, device_id, iface, date_trunc('hour', ts)`);
  await db.execute(sql`delete from status_checks where ts < now() - interval '30 days'`);
  await db.execute(sql`delete from protocol_samples where ts < now() - interval '7 days'`);
  await setSetting("last_rollup", new Date().toISOString(), 0);
}

export async function maybeRollup() {
  const last = await getSetting<string>("last_rollup", 0);
  if (last && Date.now() - new Date(last).getTime() < 60 * 60 * 1000) return;
  try {
    await rollup();
  } catch (e) {
    console.error("[netwatch] rollup failed:", e);
  }
}
