import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "./db";
import { getSetting, setSetting } from "./settings";
import { expireTimedBlocks } from "./defence-engine";

/**
 * Keeps the free database tier small: raw samples older than 24 hours are
 * summarised into one row per hour (rollup = true) and merged with any
 * existing hourly rollup row for that bucket so late/backfill samples never
 * create duplicate hourly rows. Old rolled-up/resolved history is also trimmed.
 */
export async function rollup() {
  const db = await getDb();
  await db.execute(sql`
    with affected as (
      select distinct user_id, device_id, target, date_trunc('hour', ts) as hr
      from latency_samples
      where rollup = false and ts < date_trunc('hour', now() - interval '24 hours')
    ),
    old as (
      delete from latency_samples l
      using affected a
      where l.user_id is not distinct from a.user_id
        and l.device_id is not distinct from a.device_id
        and l.target = a.target
        and date_trunc('hour', l.ts) = a.hr
      returning l.*
    )
    insert into latency_samples (user_id, device_id, target, ts, rtt_min, rtt_avg, rtt_max, jitter, loss, rollup)
    select user_id, device_id, target, date_trunc('hour', ts), min(rtt_min), avg(rtt_avg), max(rtt_max), avg(jitter), avg(loss), true
    from old group by user_id, device_id, target, date_trunc('hour', ts)`);
  await db.execute(sql`
    with affected as (
      select distinct user_id, device_id, iface, date_trunc('hour', ts) as hr
      from bandwidth_samples
      where rollup = false and ts < date_trunc('hour', now() - interval '24 hours')
    ),
    old as (
      delete from bandwidth_samples b
      using affected a
      where b.user_id is not distinct from a.user_id
        and b.device_id is not distinct from a.device_id
        and b.iface is not distinct from a.iface
        and date_trunc('hour', b.ts) = a.hr
      returning b.*
    )
    insert into bandwidth_samples (user_id, device_id, iface, ts, bytes_in, bytes_out, interval_s, rollup)
    select user_id, device_id, iface, date_trunc('hour', ts), sum(bytes_in), sum(bytes_out), sum(interval_s), true
    from old group by user_id, device_id, iface, date_trunc('hour', ts)`);
  await db.execute(sql`delete from latency_samples where rollup = true and ts < now() - interval '90 days'`);
  await db.execute(sql`delete from bandwidth_samples where rollup = true and ts < now() - interval '90 days'`);
  await db.execute(sql`delete from status_checks where ts < now() - interval '30 days'`);
  await db.execute(sql`delete from protocol_samples where ts < now() - interval '7 days'`);
  await db.execute(sql`delete from alerts where status = 'resolved' and last_seen < now() - interval '90 days'`);
  await db.execute(sql`delete from actions where status in ('done', 'failed', 'cancelled') and created_at < now() - interval '30 days'`);
  await expireTimedBlocks();
  await setSetting("last_rollup", new Date().toISOString(), 0);
}

let inFlightRollup: Promise<void> | null = null;

export async function maybeRollup() {
  if (inFlightRollup) return;
  const last = await getSetting<string>("last_rollup", 0);
  if (last && Date.now() - new Date(last).getTime() < 60 * 60 * 1000) return;
  inFlightRollup = (async () => {
    try {
      await rollup();
    } catch (e) {
      console.error("[netwatch] rollup failed:", e);
    } finally {
      inFlightRollup = null;
    }
  })();
  await inFlightRollup;
}
