import "server-only";
import { isIP } from "node:net";
import { and, asc, eq, gte, inArray, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "./db";
import { isRiskyPort } from "./net";
import { getSetting, setSetting, type AgentInfo } from "./settings";
import { emailConfigured, sendAlertEmail } from "./email";
import { maybeRollup } from "./maintenance";
import { expireTimedBlocks, getAutoDefencePolicy, hasActiveCommand, isPrivateBlockableIpv4, setTimedBlock } from "./defence-engine";

const mac = z
  .string()
  .regex(/^([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}$/)
  .transform((m) => m.toLowerCase().replace(/-/g, ":"));
const ip = z.string().min(3).max(64).refine((v) => isIP(v) !== 0, "invalid IP");
const num = z.number().finite().nullable().optional();
const nonNeg = z.number().finite().min(0);

const optStr = (max = 128) => z.string().max(max).nullable().optional();
const optIp = z
  .string()
  .max(64)
  .refine((v) => v === "" || isIP(v) !== 0, "invalid IP")
  .nullable()
  .optional()
  .transform((v) => (v ? v : null));
const optMac = z
  .string()
  .max(32)
  .refine((v) => v === "" || /^([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}$/.test(v), "invalid MAC")
  .nullable()
  .optional()
  .transform((v) => (v ? v.toLowerCase().replace(/-/g, ":") : null));

export const payloadSchema = z.object({
  // Optional sample time (used by the simulator to back-fill history). Must be within the last 8 days.
  ts: z
    .string()
    .datetime({ offset: true })
    .optional()
    .refine((t) => !t || (Date.now() - Date.parse(t) < 8 * 86400_000 && Date.parse(t) <= Date.now() + 60_000), "ts out of range"),
  agent: z
    .object({
      hostname: z.string().max(128).optional(),
      iface: z.string().max(64).optional(),
      subnet: z.string().max(64).optional(),
      gateway_ip: z.string().max(64).optional(),
      ip: z.string().max(64).nullable().optional(),
      version: z.string().max(32).optional(),
      mode: z.string().max(32).optional(),
    })
    .optional(),
  full_sweep: z.boolean().optional(),
  devices: z
    .array(
      z.object({
        ip,
        mac,
        vendor: optStr(128),
        hostname: optStr(128),
        up: z.boolean().default(true),
        is_gateway: z.boolean().optional(),
      }),
    )
    .max(4096)
    .optional(),
  latency: z
    .array(
      z.object({
        target: z.string().max(256),
        ip: z.string().max(64).optional(),
        rtt_min: num,
        rtt_avg: num,
        rtt_max: num,
        jitter: num,
        loss: z.number().min(0).max(100),
      }),
    )
    .max(4096)
    .optional(),
  ports: z
    .array(
      z.object({
        ip,
        ports: z.array(
          z.object({
            port: z.number().int().min(1).max(65535),
            protocol: z.string().max(32).default("tcp"),
            service: optStr(128),
            state: z.string().max(32).default("open"),
          }),
        ).max(2000),
      }),
    )
    .max(512)
    .optional(),
  bandwidth: z
    .object({
      iface: z
        .object({ name: z.string().max(64).optional(), bytes_in: nonNeg, bytes_out: nonNeg, interval_s: z.number().finite().positive() })
        .optional(),
      devices: z
        .array(z.object({ ip, bytes_in: nonNeg, bytes_out: nonNeg }))
        .max(4096)
        .optional(),
      interval_s: z.number().finite().positive().optional(),
    })
    .optional(),
  protocols: z
    .object({
      tcp: z.number().int().min(0).default(0),
      udp: z.number().int().min(0).default(0),
      icmp: z.number().int().min(0).default(0),
      dns: z.number().int().min(0).default(0),
      http: z.number().int().min(0).default(0),
      arp: z.number().int().min(0).default(0),
      other: z.number().int().min(0).default(0),
    })
    .optional(),
  alerts: z
    .array(
      z.object({
        type: z.enum(["arp_spoof", "port_scan", "syn_flood", "icmp_flood", "unknown_device", "rogue_dhcp"]),
        severity: z.enum(["low", "medium", "high", "critical"]).default("medium"),
        src_ip: optIp,
        src_mac: optMac,
        target: optStr(256),
        message: z.string().max(1000),
      }),
    )
    .max(500)
    .optional(),
});

export type Payload = z.infer<typeof payloadSchema>;

type NewAlert = {
  type: string;
  severity: string;
  srcIp?: string | null;
  srcMac?: string | null;
  target?: string | null;
  message: string;
};

/** Insert an alert, or bump the count of a matching open alert from the last 10 minutes. */
export async function raiseAlert(a: NewAlert, uid: number) {
  const db = await getDb();
  const srcIp = a.srcIp || null;
  const srcMac = a.srcMac || null;
  const target = a.target || null;
  const since = new Date(Date.now() - 10 * 60 * 1000);
  const [existing] = await db
    .select()
    .from(schema.alerts)
    .where(
      and(
        eq(schema.alerts.userId, uid),
        eq(schema.alerts.type, a.type),
        srcIp ? eq(schema.alerts.srcIp, srcIp) : sql`${schema.alerts.srcIp} is null`,
        srcMac ? eq(schema.alerts.srcMac, srcMac) : sql`true`,
        inArray(schema.alerts.status, ["open", "acknowledged"]),
        gte(schema.alerts.lastSeen, since),
      ),
    )
    .limit(1);
  if (existing) {
    await db
      .update(schema.alerts)
      .set({ count: sql`${schema.alerts.count} + 1`, lastSeen: new Date(), message: a.message })
      .where(eq(schema.alerts.id, existing.id));
    return;
  }
  const [row] = await db.insert(schema.alerts).values({ ...a, srcIp, srcMac, target, userId: uid }).returning();
  if (row && (row.severity === "high" || row.severity === "critical") && emailConfigured()) {
    try {
      if (await sendAlertEmail(row, uid)) {
        await db.update(schema.alerts).set({ emailed: true }).where(eq(schema.alerts.id, row.id));
      }
    } catch (e) {
      console.error("[netwatch] alert email failed:", e);
    }
  }
}

export async function ingest(p: Payload, uid: number) {
  const db = await getDb();
  const now = p.ts ? new Date(p.ts) : new Date();
  const backfill = Boolean(p.ts);

  const seen = new Date().toISOString();
  if (p.agent) {
    await setSetting("agent", { ...p.agent, lastSeen: seen } satisfies AgentInfo, uid);
  } else {
    const prev = (await getSetting<AgentInfo>("agent", uid)) ?? {};
    await setSetting("agent", { ...prev, lastSeen: seen }, uid);
  }

  // ---- Devices + up/down status ------------------------------------------
  const seenMacs = p.devices?.map((d) => d.mac) ?? [];
  if (p.devices?.length) {
    const baselineDone = await getSetting<boolean>("baseline_done", uid);
    const known = await db.select().from(schema.devices).where(and(eq(schema.devices.userId, uid), inArray(schema.devices.mac, seenMacs)));
    const byMac = new Map(known.map((d) => [d.mac, d]));
    const statusRows: { deviceId: number; up: boolean; ts: Date }[] = [];

    for (const d of p.devices) {
      const prev = byMac.get(d.mac);
      const values = {
        ip: d.ip,
        status: d.up ? "up" : "down",
        ...(d.vendor ? { vendor: d.vendor } : {}),
        ...(d.hostname ? { hostname: d.hostname } : {}),
        ...(d.is_gateway !== undefined ? { isGateway: d.is_gateway } : {}),
        ...(d.up ? { lastSeen: now } : {}),
      };
      if (backfill && prev) {
        // history import: don't overwrite the live state of a known device
        delete (values as Record<string, unknown>).status;
        delete (values as Record<string, unknown>).lastSeen;
      }
      let id: number;
      if (prev) {
        await db.update(schema.devices).set(values).where(eq(schema.devices.id, prev.id));
        id = prev.id;
      } else {
        const [row] = await db
          .insert(schema.devices)
          .values({ userId: uid, mac: d.mac, ...values, firstSeen: now, lastSeen: now })
          .returning({ id: schema.devices.id });
        id = row.id;
        if (baselineDone && !d.is_gateway && !backfill) {
          await raiseAlert({
            type: "unknown_device",
            severity: "medium",
            srcIp: d.ip,
            srcMac: d.mac,
            target: "LAN",
            message: `New device ${d.ip} (${d.mac}${d.vendor ? `, ${d.vendor}` : ""}) joined the network and is not on the trusted list.`,
          }, uid);
        }
      }
      statusRows.push({ deviceId: id, up: d.up, ts: now });
    }
    if (statusRows.length) await db.insert(schema.statusChecks).values(statusRows);
    if (!baselineDone) await setSetting("baseline_done", true, uid);
  }

  // Require two consecutive missed full sweeps before marking an online device down
  // so a single dropped ARP/ping packet does not make devices flap.
  if (p.full_sweep && !backfill) {
    const missing = await db
      .select({ id: schema.devices.id, status: schema.devices.status })
      .from(schema.devices)
      .where(and(eq(schema.devices.userId, uid), seenMacs.length ? notInArray(schema.devices.mac, seenMacs) : undefined));
    if (missing.length) {
      const missingIds = missing.map((m) => m.id);
      const idList = sql.join(missingIds.map((id) => sql`${id}`), sql`, `);
      const recentRes = await db.execute(sql`
        select distinct on (device_id) device_id as "deviceId", up
        from status_checks
        where device_id in (${idList})
        order by device_id, ts desc, id desc`);
      const lastCheck = new Map<number, boolean>();
      for (const c of recentRes.rows as { deviceId: number; up: boolean }[]) {
        lastCheck.set(Number(c.deviceId), Boolean(c.up));
      }
      const toMarkDown = missing
        .filter((m) => m.status === "up" && lastCheck.get(m.id) === false)
        .map((m) => m.id);
      if (toMarkDown.length) {
        await db.update(schema.devices).set({ status: "down" }).where(inArray(schema.devices.id, toMarkDown));
      }
      await db.insert(schema.statusChecks).values(missingIds.map((id) => ({ deviceId: id, up: false, ts: now })));
    }
  }

  const ipToId = async () => {
    const rows = await db
      .select({ id: schema.devices.id, ip: schema.devices.ip })
      .from(schema.devices)
      .where(eq(schema.devices.userId, uid))
      .orderBy(asc(sql`case when ${schema.devices.status} = 'up' then 1 else 0 end`), asc(schema.devices.lastSeen), asc(schema.devices.id));
    return new Map(rows.map((r) => [r.ip, r.id]));
  };
  let ipMap: Map<string, number> | null = null;

  // ---- Latency -------------------------------------------------------------
  if (p.latency?.length) {
    ipMap ??= await ipToId();
    const rows = p.latency.map((l) => ({
      target: l.target,
      userId: uid,
      deviceId: (l.ip && ipMap!.get(l.ip)) || (ipMap!.get(l.target) ?? null),
      ts: now,
      rttMin: l.rtt_min ?? null,
      rttAvg: l.rtt_avg ?? null,
      rttMax: l.rtt_max ?? null,
      jitter: l.jitter ?? null,
      loss: l.loss,
    }));
    await db.insert(schema.latencySamples).values(rows);
    for (const r of backfill ? [] : rows) {
      if (r.deviceId) {
        await db
          .update(schema.devices)
          .set({ lastRtt: r.rttAvg, lastLoss: r.loss })
          .where(eq(schema.devices.id, r.deviceId));
      }
    }
  }

  // ---- Port scans (replace the device's previous result) -------------------
  if (p.ports?.length) {
    ipMap ??= await ipToId();
    for (const scan of p.ports) {
      const deviceId = ipMap.get(scan.ip);
      if (!deviceId) continue;
      await db.delete(schema.portScans).where(eq(schema.portScans.deviceId, deviceId));
      if (scan.ports.length) {
        await db.insert(schema.portScans).values(
          scan.ports.map((pt) => ({
            deviceId,
            port: pt.port,
            protocol: pt.protocol,
            service: pt.service ?? null,
            state: pt.state,
            risky: isRiskyPort(pt.port),
            scannedAt: now,
          })),
        );
      }
    }
  }

  // ---- Bandwidth -----------------------------------------------------------
  if (p.bandwidth) {
    const interval = p.bandwidth.iface?.interval_s ?? p.bandwidth.interval_s ?? 5;
    const rows: (typeof schema.bandwidthSamples.$inferInsert)[] = [];
    if (p.bandwidth.iface) {
      rows.push({
        userId: uid,
        iface: p.bandwidth.iface.name ?? "lan",
        bytesIn: Math.round(p.bandwidth.iface.bytes_in),
        bytesOut: Math.round(p.bandwidth.iface.bytes_out),
        intervalS: interval,
        ts: now,
      });
    }
    if (p.bandwidth.devices?.length) {
      ipMap ??= await ipToId();
      for (const d of p.bandwidth.devices) {
        const deviceId = ipMap.get(d.ip);
        if (!deviceId) continue;
        rows.push({ userId: uid, deviceId, bytesIn: Math.round(d.bytes_in), bytesOut: Math.round(d.bytes_out), intervalS: interval, ts: now });
      }
    }
    if (rows.length) await db.insert(schema.bandwidthSamples).values(rows);
  }

  if (p.protocols) {
    await db.insert(schema.protocolSamples).values({ ...p.protocols, userId: uid, ts: now });
  }

  // ---- Alerts from the agent's detection rules -----------------------------
  if (p.alerts?.length) {
    const trusted = new Set(
      (await db.select({ ip: schema.devices.ip }).from(schema.devices).where(and(eq(schema.devices.userId, uid), eq(schema.devices.trusted, true)))).map((r) => r.ip),
    );
    const policy = !backfill ? await getAutoDefencePolicy(uid) : null;
    const autoProtectedIps = new Set<string>();
    const blockedNow = new Set<string>();
    if (policy?.enabled) {
      const devs = await db
        .select({ ip: schema.devices.ip, mac: schema.devices.mac, blocked: schema.devices.blocked, isGateway: schema.devices.isGateway })
        .from(schema.devices)
        .where(eq(schema.devices.userId, uid));
      for (const d of devs) {
        if (d.isGateway || d.ip === p.agent?.ip || d.ip === p.agent?.gateway_ip) autoProtectedIps.add(d.ip);
        if (d.blocked) blockedNow.add(d.ip);
      }
      if (p.agent?.ip) autoProtectedIps.add(p.agent.ip);
      if (p.agent?.gateway_ip) autoProtectedIps.add(p.agent.gateway_ip);
    }

    for (const a of p.alerts) {
      // Trusted devices are excluded from scan/flood alerts to cut false positives.
      if (["port_scan", "syn_flood", "icmp_flood"].includes(a.type) && a.src_ip && trusted.has(a.src_ip)) continue;
      await raiseAlert({
        type: a.type,
        severity: a.severity,
        srcIp: a.src_ip ?? null,
        srcMac: a.src_mac?.toLowerCase() ?? null,
        target: a.target ?? null,
        message: a.message,
      }, uid);

      // Optional auto-quarantine playbook for severe live threats from untrusted non-gateway hosts
      if (
        policy?.enabled &&
        isPrivateBlockableIpv4(a.src_ip) &&
        (a.severity === "high" || a.severity === "critical") &&
        policy.types.includes(a.type as (typeof policy.types)[number]) &&
        !trusted.has(a.src_ip) &&
        !autoProtectedIps.has(a.src_ip) &&
        !blockedNow.has(a.src_ip)
      ) {
        const pending = await hasActiveCommand(uid, ["block"], a.src_ip);
        if (!pending) {
          const mac = a.src_mac?.toLowerCase() ?? null;
          await db.insert(schema.actions).values({
            userId: uid,
            type: "block",
            target: a.src_ip,
            params: { ...(mac ? { mac } : {}), auto: true, reason: a.type, durationMinutes: policy.durationMinutes },
            createdBy: "auto-defence",
          });
          if (policy.durationMinutes > 0) {
            await setTimedBlock(uid, a.src_ip, mac, policy.durationMinutes);
          }
          blockedNow.add(a.src_ip);
        }
      }
    }
  }

  if (!backfill) {
    await expireTimedBlocks(uid);
    await maybeRollup();
  }

  // Config sent back to the agent.
  const devs = await db
    .select({ ip: schema.devices.ip, mac: schema.devices.mac, trusted: schema.devices.trusted, blocked: schema.devices.blocked })
    .from(schema.devices)
    .where(eq(schema.devices.userId, uid));
  return {
    trusted_macs: devs.filter((d) => d.trusted).map((d) => d.mac),
    blocked_ips: devs.filter((d) => d.blocked).map((d) => d.ip),
    pending_commands: (
      await db.select({ n: sql<number>`count(*)::int` }).from(schema.actions).where(and(eq(schema.actions.userId, uid), eq(schema.actions.status, "pending")))
    )[0].n,
  };
}
