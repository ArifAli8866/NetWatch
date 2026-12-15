import { createHmac } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { and, eq, sql } from "drizzle-orm";

import { verifyAgent } from "@/lib/agent-auth";
import { getDb, schema } from "@/lib/db";
import { ingest, payloadSchema, raiseAlert } from "@/lib/ingest";
import { rollup } from "@/lib/maintenance";
import { expireTimedBlocks } from "@/lib/defence-engine";
import { getSetting, setSetting } from "@/lib/settings";

const pgliteDir = mkdtempSync(join(tmpdir(), "netwatch-web-test-"));

function signHeaders(key: string, body: string, opts?: { keyId?: string; ts?: number; sig?: string }) {
  const ts = String(opts?.ts ?? Math.floor(Date.now() / 1000));
  const sig = opts?.sig ?? createHmac("sha256", key).update(`${ts}.${body}`).digest("hex");
  const headers: Record<string, string> = {
    "x-netwatch-timestamp": ts,
    "x-netwatch-signature": sig,
  };
  if (opts?.keyId !== undefined) headers["x-netwatch-key-id"] = opts.keyId;
  return headers;
}

describe("NetWatch backend & PGlite integration", () => {
  let adminUid = 0;
  let user2Uid = 0;
  const user2KeyId = "nw_user2_key";
  const user2Key = `${user2KeyId}.secret_token_value`;

  before(async () => {
    delete process.env.DATABASE_URL;
    process.env.PGLITE_DIR = pgliteDir;
    process.env.AUTH_SECRET = "test-auth-secret-not-for-prod";
    process.env.AGENT_API_KEY = "legacy-test-key";
    process.env.ADMIN_EMAIL = "Admin@NetWatch.Local";
    process.env.ADMIN_PASSWORD = "test-password";

    const db = await getDb();
    const [admin] = await db.select().from(schema.users).where(eq(schema.users.email, "admin@netwatch.local"));
    assert.ok(admin, "bootstrap should create lowercased admin user");
    adminUid = admin.id;

    const [u2] = await db
      .insert(schema.users)
      .values({
        name: "Tenant Two",
        email: "tenant2@netwatch.local",
        passwordHash: "unused",
        role: "admin",
        agentKeyId: user2KeyId,
        agentKey: user2Key,
      })
      .returning();
    user2Uid = u2.id;
  });

  after(() => {
    rmSync(pgliteDir, { recursive: true, force: true });
  });

  it("verifies legacy and per-user HMAC signatures and rejects bad requests", async () => {
    const body = JSON.stringify({ ping: true });

    const missing = await verifyAgent(new Request("http://localhost/api/agent/ingest", { method: "POST", body }), body);
    assert.deepEqual(missing, { error: "missing signature headers" });

    const stale = await verifyAgent(
      new Request("http://localhost/api/agent/ingest", {
        method: "POST",
        headers: signHeaders(user2Key, body, { keyId: user2KeyId, ts: Math.floor(Date.now() / 1000) - 600 }),
        body,
      }),
      body,
    );
    assert.deepEqual(stale, { error: "stale or invalid timestamp" });

    const emptyKeyId = await verifyAgent(
      new Request("http://localhost/api/agent/ingest", {
        method: "POST",
        headers: signHeaders(user2Key, body, { keyId: "   " }),
        body,
      }),
      body,
    );
    assert.match("error" in emptyKeyId ? emptyKeyId.error : "", /unknown agent key/);

    const badSig = await verifyAgent(
      new Request("http://localhost/api/agent/ingest", {
        method: "POST",
        headers: signHeaders("wrong-key", body, { keyId: user2KeyId }),
        body,
      }),
      body,
    );
    assert.deepEqual(badSig, { error: "bad signature" });

    const validTenant = await verifyAgent(
      new Request("http://localhost/api/agent/ingest", {
        method: "POST",
        headers: signHeaders(user2Key, body, { keyId: user2KeyId }),
        body,
      }),
      body,
    );
    assert.deepEqual(validTenant, { uid: user2Uid });

    const validLegacy = await verifyAgent(
      new Request("http://localhost/api/agent/ingest", {
        method: "POST",
        headers: signHeaders("legacy-test-key", body),
        body,
      }),
      body,
    );
    assert.deepEqual(validLegacy, { uid: adminUid });
  });

  it("validates and normalizes ingest payloads", () => {
    const parsed = payloadSchema.parse({
      devices: [{ ip: "192.168.1.50", mac: "AA-BB-CC-DD-EE-FF", up: true }],
      alerts: [{ type: "port_scan", src_ip: "", src_mac: "", message: "scan detected" }],
    });
    assert.equal(parsed.devices?.[0].mac, "aa:bb:cc:dd:ee:ff");
    assert.equal(parsed.alerts?.[0].src_ip, null);
    assert.equal(parsed.alerts?.[0].src_mac, null);

    assert.equal(
      payloadSchema.safeParse({
        ts: new Date(Date.now() - 10 * 86400_000).toISOString(),
      }).success,
      false,
    );
    assert.equal(
      payloadSchema.safeParse({
        ports: [{ ip: "not-an-ip", ports: [{ port: 80 }] }],
      }).success,
      false,
    );
    assert.equal(
      payloadSchema.safeParse({
        ports: [{ ip: "192.168.1.1", ports: [{ port: 70000 }] }],
      }).success,
      false,
    );
  });

  it("ingests telemetry scoped per tenant, detects consecutive missed sweeps, and deduplicates alerts", async () => {
    const db = await getDb();

    // 1. Initial baseline sweep for user2 with gateway + host
    const baseline = payloadSchema.parse({
      agent: { hostname: "pi-probe", iface: "eth0", subnet: "192.168.10.0/24", gateway_ip: "192.168.10.1" },
      full_sweep: true,
      devices: [
        { ip: "192.168.10.1", mac: "00:11:22:33:44:01", hostname: "gw", up: true, is_gateway: true },
        { ip: "192.168.10.20", mac: "00:11:22:33:44:20", hostname: "workstation", up: true },
      ],
      latency: [{ target: "1.1.1.1", rtt_avg: 12.5, rtt_min: 10, rtt_max: 15, jitter: 1.2, loss: 0 }],
      ports: [{ ip: "192.168.10.20", ports: [{ port: 23, protocol: "tcp", service: "telnet" }] }],
      bandwidth: {
        iface: { name: "eth0", bytes_in: 2048, bytes_out: 1024, interval_s: 5 },
        devices: [{ ip: "192.168.10.20", bytes_in: 1500, bytes_out: 500 }],
      },
      protocols: { tcp: 10, udp: 2, icmp: 1, dns: 3, http: 1, arp: 1, other: 0 },
    });
    const res1 = await ingest(baseline, user2Uid);
    assert.deepEqual(res1, { trusted_macs: [], blocked_ips: [], pending_commands: 0 });

    // User1 (admin) must not see user2's devices
    const adminDevs = await db.select().from(schema.devices).where(eq(schema.devices.userId, adminUid));
    assert.equal(adminDevs.length, 0);

    // Risky port flag recorded on port 23
    const [ws] = await db
      .select()
      .from(schema.devices)
      .where(and(eq(schema.devices.userId, user2Uid), eq(schema.devices.ip, "192.168.10.20")));
    assert.ok(ws);
    const ports = await db.select().from(schema.portScans).where(eq(schema.portScans.deviceId, ws.id));
    assert.equal(ports.length, 1);
    assert.equal(ports[0].risky, true);

    // 2. Miss 1 full_sweep -> workstation remains up (anti-flap)
    await ingest(payloadSchema.parse({ full_sweep: true, devices: [{ ip: "192.168.10.1", mac: "00:11:22:33:44:01", up: true, is_gateway: true }] }), user2Uid);
    const [wsAfter1] = await db.select().from(schema.devices).where(eq(schema.devices.id, ws.id));
    assert.equal(wsAfter1.status, "up");

    // 3. Miss 2 consecutive full_sweeps (with empty devices) -> marked down
    await ingest(payloadSchema.parse({ full_sweep: true, devices: [] }), user2Uid);
    const [wsAfter2] = await db.select().from(schema.devices).where(eq(schema.devices.id, ws.id));
    assert.equal(wsAfter2.status, "down");

    // 4. Mark workstation trusted and raise duplicate alerts vs trusted flood alerts
    await db.update(schema.devices).set({ trusted: true }).where(eq(schema.devices.id, ws.id));
    await raiseAlert({ type: "arp_spoof", severity: "high", srcIp: "192.168.10.99", srcMac: "aa:bb:cc:00:00:99", message: "first" }, user2Uid);
    await raiseAlert({ type: "arp_spoof", severity: "high", srcIp: "192.168.10.99", srcMac: "aa:bb:cc:00:00:99", message: "second" }, user2Uid);
    await ingest(
      payloadSchema.parse({
        alerts: [{ type: "syn_flood", severity: "high", src_ip: "192.168.10.20", message: "ignored for trusted" }],
      }),
      user2Uid,
    );

    const u2Alerts = await db.select().from(schema.alerts).where(eq(schema.alerts.userId, user2Uid));
    assert.equal(u2Alerts.length, 1);
    assert.equal(u2Alerts[0].count, 2);
    assert.equal(u2Alerts[0].message, "second");
  });

  it("merges old raw samples into existing hourly rollups without duplicates and enforces retention", async () => {
    const db = await getDb();
    const bucketHour = new Date(Math.floor((Date.now() - 48 * 3600_000) / 3600_000) * 3600_000);
    const sample1 = new Date(bucketHour.getTime() + 5 * 60_000);
    const sample2 = new Date(bucketHour.getTime() + 10 * 60_000);
    const expired = new Date(Date.now() - 100 * 86400_000);

    // Existing hourly rollup + two raw samples in the same hour, plus expired rows
    await db.insert(schema.bandwidthSamples).values([
      { userId: user2Uid, iface: "eth0", ts: bucketHour, bytesIn: 1000, bytesOut: 500, intervalS: 60, rollup: true },
      { userId: user2Uid, iface: "eth0", ts: sample1, bytesIn: 200, bytesOut: 100, intervalS: 5, rollup: false },
      { userId: user2Uid, iface: "eth0", ts: sample2, bytesIn: 300, bytesOut: 150, intervalS: 5, rollup: false },
      { userId: user2Uid, iface: "eth0", ts: expired, bytesIn: 999, bytesOut: 999, intervalS: 60, rollup: true },
    ]);
    await db.insert(schema.latencySamples).values([
      { userId: user2Uid, target: "8.8.8.8", ts: bucketHour, rttMin: 10, rttAvg: 12, rttMax: 14, jitter: 1, loss: 0, rollup: true },
      { userId: user2Uid, target: "8.8.8.8", ts: sample1, rttMin: 8, rttAvg: 16, rttMax: 20, jitter: 2, loss: 0, rollup: false },
      { userId: user2Uid, target: "8.8.8.8", ts: expired, rttMin: 1, rttAvg: 1, rttMax: 1, jitter: 0, loss: 0, rollup: true },
    ]);
    await db.insert(schema.actions).values([
      { userId: user2Uid, type: "ping", status: "done", createdAt: new Date(Date.now() - 40 * 86400_000) },
      { userId: user2Uid, type: "ping", status: "pending", createdAt: new Date(Date.now() - 40 * 86400_000) },
    ]);

    await rollup();

    const bwRows = await db
      .select()
      .from(schema.bandwidthSamples)
      .where(and(eq(schema.bandwidthSamples.userId, user2Uid), eq(schema.bandwidthSamples.iface, "eth0"), sql`${schema.bandwidthSamples.deviceId} is null`));
    // Original baseline 'eth0' (5s recent) + merged hourly rollup = 2 rows; no duplicate hourly rows, expired deleted
    const mergedHourRows = bwRows.filter((r) => r.rollup);
    assert.equal(mergedHourRows.length, 1);
    assert.equal(mergedHourRows[0].bytesIn, 1500);
    assert.equal(mergedHourRows[0].bytesOut, 750);
    assert.equal(mergedHourRows[0].intervalS, 70);

    const lat8888 = await db
      .select()
      .from(schema.latencySamples)
      .where(and(eq(schema.latencySamples.userId, user2Uid), eq(schema.latencySamples.target, "8.8.8.8")));
    assert.equal(lat8888.length, 1);
    assert.equal(lat8888[0].rollup, true);
    assert.equal(lat8888[0].rttMin, 8);
    assert.equal(lat8888[0].rttMax, 20);

    const remainingActions = await db.select().from(schema.actions).where(eq(schema.actions.userId, user2Uid));
    assert.equal(remainingActions.length, 1);
    assert.equal(remainingActions[0].status, "pending");
  });

  it("executes auto-quarantine playbook on severe threats and expires timed blocks", async () => {
    const db = await getDb();
    await setSetting(
      "auto_defence",
      { enabled: true, durationMinutes: 15, types: ["arp_spoof", "port_scan"] },
      user2Uid,
    );

    // Live critical alert from an untrusted non-gateway host triggers automatic timed block
    const res = await ingest(
      payloadSchema.parse({
        agent: { hostname: "pi-probe", iface: "eth0", gateway_ip: "192.168.10.1", ip: "192.168.10.10" },
        alerts: [
          {
            type: "arp_spoof",
            severity: "critical",
            src_ip: "192.168.10.88",
            src_mac: "aa:bb:cc:dd:ee:88",
            target: "192.168.10.1",
            message: "Gateway spoofing detected",
          },
          // Must NEVER auto-block gateway even if alert references its IP
          {
            type: "arp_spoof",
            severity: "critical",
            src_ip: "192.168.10.1",
            src_mac: "00:11:22:33:44:01",
            message: "Should not auto-block gateway",
          },
        ],
      }),
      user2Uid,
    );
    assert.ok(res.pending_commands >= 1);

    const queuedBlocks = await db
      .select()
      .from(schema.actions)
      .where(and(eq(schema.actions.userId, user2Uid), eq(schema.actions.type, "block"), eq(schema.actions.target, "192.168.10.88")));
    assert.equal(queuedBlocks.length, 1);
    assert.equal(queuedBlocks[0].createdBy, "auto-defence");

    const gwBlocks = await db
      .select()
      .from(schema.actions)
      .where(and(eq(schema.actions.userId, user2Uid), eq(schema.actions.type, "block"), eq(schema.actions.target, "192.168.10.1")));
    assert.equal(gwBlocks.length, 0);

    const timedAfter = await getSetting<Record<string, { expiresAt: string }>>("timed_blocks", user2Uid);
    assert.ok(timedAfter?.["192.168.10.88"]?.expiresAt);

    // Force-expire timed block and verify automatic unblock action is queued
    await setSetting(
      "timed_blocks",
      { "192.168.10.88": { expiresAt: new Date(Date.now() - 60_000).toISOString(), mac: "aa:bb:cc:dd:ee:88" } },
      user2Uid,
    );
    const expiredCount = await expireTimedBlocks(user2Uid);
    assert.equal(expiredCount, 1);

    const unblocks = await db
      .select()
      .from(schema.actions)
      .where(and(eq(schema.actions.userId, user2Uid), eq(schema.actions.type, "unblock"), eq(schema.actions.target, "192.168.10.88")));
    assert.equal(unblocks.length, 1);
    const timedCleared = await getSetting<Record<string, unknown>>("timed_blocks", user2Uid);
    assert.equal(timedCleared?.["192.168.10.88"], undefined);
  });
});
