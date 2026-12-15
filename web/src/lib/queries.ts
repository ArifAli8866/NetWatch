import "server-only";
import { and, desc, eq, gte, ilike, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { getDb, schema } from "./db";
import { RANGES, deviceLabel, type RangeKey } from "./net";
import { getSetting, type AgentInfo } from "./settings";
import { currentUid } from "./tenant";
import type { SecurityBaseline, TimedBlockMap } from "./defence-policy";
import { computeSecurityAudit } from "./security-audit";

// Every query is scoped to the signed-in account's workspace.

const since = (seconds: number) => new Date(Date.now() - seconds * 1000);

export async function getAgentStatus() {
  const agent = await getSetting<AgentInfo>("agent", await currentUid());
  const checkedAt = Date.now();
  const online = agent?.lastSeen ? checkedAt - new Date(agent.lastSeen).getTime() < 90_000 : false;
  return { agent, online, checkedAt };
}

export async function getDevices() {
  const uid = await currentUid();
  const db = await getDb();
  const devices = await db
    .select()
    .from(schema.devices)
    .where(eq(schema.devices.userId, uid))
    .orderBy(desc(schema.devices.isGateway), schema.devices.ip);
  const ids = devices.map((d) => d.id);
  const uptime = ids.length
    ? await db
        .select({
          deviceId: schema.statusChecks.deviceId,
          pct: sql<number>`round(100.0 * avg(case when ${schema.statusChecks.up} then 1 else 0 end), 1)::float`,
        })
        .from(schema.statusChecks)
        .where(and(inArray(schema.statusChecks.deviceId, ids), gte(schema.statusChecks.ts, since(86400))))
        .groupBy(schema.statusChecks.deviceId)
    : [];
  const risky = ids.length
    ? await db
        .select({
          deviceId: schema.portScans.deviceId,
          n: sql<number>`count(*)::int`,
          risky: sql<number>`sum(case when ${schema.portScans.risky} then 1 else 0 end)::int`,
        })
        .from(schema.portScans)
        .where(inArray(schema.portScans.deviceId, ids))
        .groupBy(schema.portScans.deviceId)
    : [];
  const up = new Map(uptime.map((u) => [u.deviceId, u.pct]));
  const ports = new Map(risky.map((r) => [r.deviceId, r]));
  // Sort IPv4 numerically; IPv6/other lexicographically after IPv4
  const ipKey = (ip: string) =>
    ip.includes(".") && !ip.includes(":") ? `0:${ip.split(".").map((x) => x.padStart(3, "0")).join(".")}` : `1:${ip}`;
  return devices
    .map((d) => ({ ...d, uptime: up.get(d.id) ?? null, openPorts: ports.get(d.id)?.n ?? 0, riskyPorts: ports.get(d.id)?.risky ?? 0 }))
    .sort((a, b) => Number(b.isGateway) - Number(a.isGateway) || ipKey(a.ip).localeCompare(ipKey(b.ip)));
}
export type DeviceRow = Awaited<ReturnType<typeof getDevices>>[number];

const MAX_PG_INT = 2_147_483_647;
const validId = (id: number) => Number.isInteger(id) && id > 0 && id <= MAX_PG_INT;

export async function getDevice(id: number) {
  if (!validId(id)) return null;
  const uid = await currentUid();
  const db = await getDb();
  const [device] = await db
    .select()
    .from(schema.devices)
    .where(and(eq(schema.devices.id, id), eq(schema.devices.userId, uid)));
  if (!device) return null;
  const ports = await db.select().from(schema.portScans).where(eq(schema.portScans.deviceId, id)).orderBy(schema.portScans.port);
  const latency = await db
    .select({ ts: schema.latencySamples.ts, avg: schema.latencySamples.rttAvg, min: schema.latencySamples.rttMin, max: schema.latencySamples.rttMax, jitter: schema.latencySamples.jitter, loss: schema.latencySamples.loss })
    .from(schema.latencySamples)
    .where(and(eq(schema.latencySamples.deviceId, id), gte(schema.latencySamples.ts, since(3600 * 6))))
    .orderBy(schema.latencySamples.ts);
  const hourly = await db
    .select({
      hour: sql<string>`date_trunc('hour', ${schema.statusChecks.ts})`,
      pct: sql<number>`round(100.0 * avg(case when ${schema.statusChecks.up} then 1 else 0 end), 1)::float`,
    })
    .from(schema.statusChecks)
    .where(and(eq(schema.statusChecks.deviceId, id), gte(schema.statusChecks.ts, since(86400))))
    .groupBy(sql`1`)
    .orderBy(sql`1`);
  const bw = await db
    .select({ bytesIn: sql<number>`coalesce(sum(${schema.bandwidthSamples.bytesIn}),0)::float`, bytesOut: sql<number>`coalesce(sum(${schema.bandwidthSamples.bytesOut}),0)::float` })
    .from(schema.bandwidthSamples)
    .where(and(eq(schema.bandwidthSamples.deviceId, id), gte(schema.bandwidthSamples.ts, since(86400))));
  const alerts = await db
    .select()
    .from(schema.alerts)
    .where(
      and(
        eq(schema.alerts.userId, uid),
        sql`(${schema.alerts.srcIp} = ${device.ip} or ${schema.alerts.srcMac} = ${device.mac} or ${schema.alerts.target} = ${device.ip})`,
      ),
    )
    .orderBy(desc(schema.alerts.lastSeen))
    .limit(10);
  const uptime =
    hourly.length > 0 ? Math.round((hourly.reduce((s, h) => s + h.pct, 0) / hourly.length) * 10) / 10 : null;
  return {
    now: Date.now(),
    device,
    ports,
    latency: latency.map((l) => ({ ...l, t: new Date(l.ts).getTime() })),
    hourly: hourly.map((h) => ({ t: new Date(h.hour).getTime(), pct: h.pct })),
    traffic24h: bw[0],
    alerts,
    uptime,
  };
}

/** Latency series for a target bucketed for the given range. */
export async function getLatencySeries(targets: string[], range: RangeKey) {
  const uid = await currentUid();
  const db = await getDb();
  const { seconds, bucket } = RANGES[range];
  const rows = await db
    .select({
      target: schema.latencySamples.target,
      t: sql<string>`to_timestamp(floor(extract(epoch from ${schema.latencySamples.ts}) / ${bucket}) * ${bucket})`,
      avg: sql<number>`avg(${schema.latencySamples.rttAvg})::float`,
      jitter: sql<number>`avg(${schema.latencySamples.jitter})::float`,
      loss: sql<number>`avg(${schema.latencySamples.loss})::float`,
    })
    .from(schema.latencySamples)
    .where(
      and(
        eq(schema.latencySamples.userId, uid),
        inArray(schema.latencySamples.target, targets),
        gte(schema.latencySamples.ts, since(seconds)),
      ),
    )
    .groupBy(sql`1`, sql`2`)
    .orderBy(sql`2`);
  // pivot: one row per time with columns per target
  const map = new Map<number, Record<string, number | null>>();
  for (const r of rows) {
    const t = new Date(r.t).getTime();
    const row = map.get(t) ?? { t };
    row[`${r.target}`] = r.avg == null ? null : Math.round(r.avg * 10) / 10;
    row[`${r.target}_loss`] = Math.round(r.loss * 10) / 10;
    row[`${r.target}_jitter`] = r.jitter == null ? null : Math.round(r.jitter * 10) / 10;
    map.set(t, row);
  }
  return [...map.values()];
}

export async function getLatestLatency(target: string) {
  const uid = await currentUid();
  const db = await getDb();
  const [row] = await db
    .select()
    .from(schema.latencySamples)
    .where(and(eq(schema.latencySamples.userId, uid), eq(schema.latencySamples.target, target)))
    .orderBy(desc(schema.latencySamples.ts))
    .limit(1);
  return row ?? null;
}

/** Interface bandwidth in bits per second, bucketed. */
export async function getBandwidthSeries(range: RangeKey) {
  const uid = await currentUid();
  const db = await getDb();
  const { seconds, bucket } = RANGES[range];
  const rows = await db
    .select({
      t: sql<string>`to_timestamp(floor(extract(epoch from ${schema.bandwidthSamples.ts}) / ${bucket}) * ${bucket})`,
      bin: sql<number>`sum(${schema.bandwidthSamples.bytesIn})::float`,
      bout: sql<number>`sum(${schema.bandwidthSamples.bytesOut})::float`,
      secs: sql<number>`sum(${schema.bandwidthSamples.intervalS})::float`,
    })
    .from(schema.bandwidthSamples)
    .where(
      and(
        eq(schema.bandwidthSamples.userId, uid),
        isNull(schema.bandwidthSamples.deviceId),
        gte(schema.bandwidthSamples.ts, since(seconds)),
      ),
    )
    .groupBy(sql`1`)
    .orderBy(sql`1`);
  return rows.map((r) => ({
    t: new Date(r.t).getTime(),
    down: r.secs ? Math.round((r.bin * 8) / r.secs) : 0,
    up: r.secs ? Math.round((r.bout * 8) / r.secs) : 0,
  }));
}

export async function getBandwidthTotals(range: RangeKey) {
  const uid = await currentUid();
  const db = await getDb();
  const [r] = await db
    .select({
      bytesIn: sql<number>`coalesce(sum(${schema.bandwidthSamples.bytesIn}),0)::float`,
      bytesOut: sql<number>`coalesce(sum(${schema.bandwidthSamples.bytesOut}),0)::float`,
    })
    .from(schema.bandwidthSamples)
    .where(
      and(
        eq(schema.bandwidthSamples.userId, uid),
        isNull(schema.bandwidthSamples.deviceId),
        gte(schema.bandwidthSamples.ts, since(RANGES[range].seconds)),
      ),
    );
  return (r?.bytesIn ?? 0) + (r?.bytesOut ?? 0);
}

export async function getTopTalkers(range: RangeKey, limit = 8) {
  const uid = await currentUid();
  const db = await getDb();
  const rows = await db
    .select({
      id: schema.devices.id,
      ip: schema.devices.ip,
      dname: schema.devices.name,
      hostname: schema.devices.hostname,
      vendor: schema.devices.vendor,
      bytesIn: sql<number>`sum(${schema.bandwidthSamples.bytesIn})::float`,
      bytesOut: sql<number>`sum(${schema.bandwidthSamples.bytesOut})::float`,
    })
    .from(schema.bandwidthSamples)
    .innerJoin(schema.devices, eq(schema.devices.id, schema.bandwidthSamples.deviceId))
    .where(
      and(
        eq(schema.bandwidthSamples.userId, uid),
        eq(schema.devices.userId, uid),
        isNotNull(schema.bandwidthSamples.deviceId),
        gte(schema.bandwidthSamples.ts, since(RANGES[range].seconds)),
      ),
    )
    .groupBy(schema.devices.id)
    .orderBy(sql`sum(${schema.bandwidthSamples.bytesIn}) + sum(${schema.bandwidthSamples.bytesOut}) desc`)
    .limit(limit);
  return rows.map((r) => ({ ...r, name: deviceLabel({ name: r.dname, hostname: r.hostname, vendor: r.vendor }) }));
}

export async function getProtocolTotals(range: RangeKey) {
  const uid = await currentUid();
  const db = await getDb();
  const [r] = await db
    .select({
      tcp: sql<number>`coalesce(sum(tcp),0)::int`,
      udp: sql<number>`coalesce(sum(udp),0)::int`,
      icmp: sql<number>`coalesce(sum(icmp),0)::int`,
      dns: sql<number>`coalesce(sum(dns),0)::int`,
      http: sql<number>`coalesce(sum(http),0)::int`,
      arp: sql<number>`coalesce(sum(arp),0)::int`,
      other: sql<number>`coalesce(sum(other),0)::int`,
    })
    .from(schema.protocolSamples)
    .where(and(eq(schema.protocolSamples.userId, uid), gte(schema.protocolSamples.ts, since(RANGES[range].seconds))));
  return r;
}

export async function getAlerts(opts: { status?: string; type?: string; severity?: string; q?: string; limit?: number } = {}) {
  const uid = await currentUid();
  const db = await getDb();
  const conds = [eq(schema.alerts.userId, uid)];
  if (opts.status && opts.status !== "all") conds.push(eq(schema.alerts.status, opts.status));
  if (opts.type && opts.type !== "all") conds.push(eq(schema.alerts.type, opts.type));
  if (opts.severity && opts.severity !== "all") conds.push(eq(schema.alerts.severity, opts.severity));
  const q = opts.q?.trim();
  if (q) {
    const pat = `%${q}%`;
    conds.push(or(ilike(schema.alerts.message, pat), ilike(schema.alerts.srcIp, pat), ilike(schema.alerts.srcMac, pat))!);
  }
  return db
    .select()
    .from(schema.alerts)
    .where(and(...conds))
    .orderBy(desc(schema.alerts.lastSeen))
    .limit(opts.limit ?? 200);
}

export async function getAlertCounts() {
  const uid = await currentUid();
  const db = await getDb();
  const rows = await db
    .select({ severity: schema.alerts.severity, n: sql<number>`count(*)::int` })
    .from(schema.alerts)
    .where(and(eq(schema.alerts.userId, uid), eq(schema.alerts.status, "open")))
    .groupBy(schema.alerts.severity);
  const out = { low: 0, medium: 0, high: 0, critical: 0, total: 0 };
  for (const r of rows) {
    out[r.severity as keyof typeof out] = r.n;
    out.total += r.n;
  }
  return out;
}

export async function getActions(types?: string[], limit = 50) {
  const uid = await currentUid();
  const db = await getDb();
  return db
    .select()
    .from(schema.actions)
    .where(and(eq(schema.actions.userId, uid), types ? inArray(schema.actions.type, types) : undefined))
    .orderBy(desc(schema.actions.id))
    .limit(limit);
}

/** Addresses whose most recent completed block/unblock command was a block. */
export async function getBlockedAddresses() {
  const uid = await currentUid();
  const db = await getDb();
  const rows = await db.execute(sql`
    select distinct on (a.target) a.target as ip, a.type, a.completed_at as "completedAt", a.created_by as "createdBy",
           d.id as "deviceId", coalesce(d.mac, a.params->>'mac') as mac, d.name, d.hostname, d.vendor
    from actions a
    left join devices d on d.ip = a.target and d.user_id = a.user_id
    where a.user_id = ${uid} and a.type in ('block', 'unblock') and a.status = 'done'
    order by a.target, a.id desc`);
  type Row = {
    ip: string;
    type: string;
    completedAt: string | null;
    createdBy: string | null;
    deviceId: number | null;
    mac: string | null;
    name: string | null;
    hostname: string | null;
    vendor: string | null;
  };
  const timed = (await getSetting<TimedBlockMap>("timed_blocks", uid)) ?? {};
  return (rows.rows as Row[])
    .filter((r) => r.type === "block")
    .map((r) => ({ ...r, expiresAt: timed[r.ip]?.expiresAt ?? null }));
}

export async function getTopologyData() {
  const uid = await currentUid();
  const db = await getDb();
  const [devices, trafficRows, openAlerts, portRows] = await Promise.all([
    getDevices(),
    db
      .select({
        deviceId: schema.bandwidthSamples.deviceId,
        bytes: sql<number>`coalesce(sum(${schema.bandwidthSamples.bytesIn}) + sum(${schema.bandwidthSamples.bytesOut}), 0)::float`,
      })
      .from(schema.bandwidthSamples)
      .where(and(eq(schema.bandwidthSamples.userId, uid), isNotNull(schema.bandwidthSamples.deviceId), gte(schema.bandwidthSamples.ts, since(86400))))
      .groupBy(schema.bandwidthSamples.deviceId),
    getAlerts({ status: "open", limit: 100 }),
    db
      .select({ deviceId: schema.portScans.deviceId, port: schema.portScans.port, service: schema.portScans.service, risky: schema.portScans.risky })
      .from(schema.portScans)
      .innerJoin(schema.devices, eq(schema.devices.id, schema.portScans.deviceId))
      .where(eq(schema.devices.userId, uid)),
  ]);

  const bytesMap = new Map<number, number>();
  for (const r of trafficRows) {
    if (r.deviceId != null) bytesMap.set(r.deviceId, r.bytes);
  }
  const alertsByIp = new Map<string, { severity: string; type: string; message: string }>();
  for (const a of openAlerts) {
    if (a.srcIp && !alertsByIp.has(a.srcIp)) {
      alertsByIp.set(a.srcIp, { severity: a.severity, type: a.type, message: a.message });
    }
  }
  const portsByDev = new Map<number, { port: number; service: string | null; risky: boolean }[]>();
  for (const p of portRows) {
    const arr = portsByDev.get(p.deviceId) ?? [];
    arr.push({ port: p.port, service: p.service, risky: p.risky });
    portsByDev.set(p.deviceId, arr);
  }

  return devices.map((d) => ({
    id: d.id,
    ip: d.ip,
    mac: d.mac,
    label: deviceLabel(d),
    vendor: d.vendor,
    hostname: d.hostname,
    status: d.status,
    trusted: d.trusted,
    blocked: d.blocked,
    isGateway: d.isGateway,
    lastRtt: d.lastRtt,
    lastLoss: d.lastLoss,
    openPorts: d.openPorts,
    riskyPorts: d.riskyPorts,
    bytes24h: bytesMap.get(d.id) ?? 0,
    alert: alertsByIp.get(d.ip) ?? null,
    ports: portsByDev.get(d.id) ?? [],
  }));
}

export async function getSecurityAuditData() {
  const uid = await currentUid();
  const db = await getDb();
  const [devices, openAlerts, portRows, arp, baseline] = await Promise.all([
    getDevices(),
    getAlerts({ status: "open", limit: 100 }),
    db
      .select({ deviceId: schema.portScans.deviceId, port: schema.portScans.port })
      .from(schema.portScans)
      .innerJoin(schema.devices, eq(schema.devices.id, schema.portScans.deviceId))
      .where(eq(schema.devices.userId, uid)),
    getSetting<{ enabled?: boolean }>("arp_protection", uid),
    getSetting<SecurityBaseline>("security_baseline", uid),
  ]);
  const portsMap = new Map<number, number[]>();
  for (const p of portRows) {
    const list = portsMap.get(p.deviceId) ?? [];
    list.push(p.port);
    portsMap.set(p.deviceId, list);
  }
  return computeSecurityAudit({
    devices: devices.map((d) => ({
      id: d.id,
      ip: d.ip,
      mac: d.mac,
      name: d.name,
      hostname: d.hostname,
      vendor: d.vendor,
      status: d.status,
      trusted: d.trusted,
      blocked: d.blocked,
      isGateway: d.isGateway,
      openPorts: portsMap.get(d.id) ?? [],
    })),
    openAlerts: openAlerts.map((a) => ({ id: a.id, type: a.type, severity: a.severity, srcIp: a.srcIp })),
    arpProtected: Boolean(arp?.enabled),
    baseline,
  });
}

/** Hourly download/upload for one device in bits per second. Returns [] if the device isn't in this account. */
export async function getDeviceTraffic(id: number, hours = 24) {
  if (!validId(id)) return [];
  const uid = await currentUid();
  const db = await getDb();
  const [owned] = await db
    .select({ id: schema.devices.id })
    .from(schema.devices)
    .where(and(eq(schema.devices.id, id), eq(schema.devices.userId, uid)))
    .limit(1);
  if (!owned) return [];
  const rows = await db
    .select({
      t: sql<string>`to_timestamp(floor(extract(epoch from ${schema.bandwidthSamples.ts}) / 3600) * 3600)`,
      bin: sql<number>`sum(${schema.bandwidthSamples.bytesIn})::float`,
      bout: sql<number>`sum(${schema.bandwidthSamples.bytesOut})::float`,
      secs: sql<number>`sum(${schema.bandwidthSamples.intervalS})::float`,
    })
    .from(schema.bandwidthSamples)
    .where(
      and(
        eq(schema.bandwidthSamples.userId, uid),
        eq(schema.bandwidthSamples.deviceId, id),
        gte(schema.bandwidthSamples.ts, since(hours * 3600)),
      ),
    )
    .groupBy(sql`1`)
    .orderBy(sql`1`);
  return rows.map((r) => ({
    t: new Date(r.t).getTime(),
    down: r.secs ? Math.round((r.bin * 8) / r.secs) : 0,
    up: r.secs ? Math.round((r.bout * 8) / r.secs) : 0,
  }));
}
