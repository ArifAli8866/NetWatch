import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  deviceKind,
  deviceLabel,
  formatBits,
  formatBitsShort,
  formatBytes,
  healthLabel,
  healthScore,
  isRiskyPort,
  parseRange,
  requestOrigin,
} from "@/lib/net";

describe("net helpers", () => {
  it("flags insecure/exposed ports and allows safe ones", () => {
    assert.equal(isRiskyPort(23), true);
    assert.equal(isRiskyPort(445), true);
    assert.equal(isRiskyPort(3389), true);
    assert.equal(isRiskyPort(22), false);
    assert.equal(isRiskyPort(443), false);
  });

  it("formats bits and bytes cleanly across scales", () => {
    assert.equal(formatBits(500), "500 bps");
    assert.equal(formatBits(1500), "1.5 Kbps");
    assert.equal(formatBits(12_500_000), "13 Mbps");
    assert.equal(formatBitsShort(2_500_000_000), "2.5G");
    assert.equal(formatBytes(0), "0 B");
    assert.equal(formatBytes(1536), "1.5 KB");
  });

  it("builds human-friendly labels and infers device kind", () => {
    assert.equal(deviceLabel({ name: "NAS", hostname: "nas.local", vendor: "Synology" }), "NAS");
    assert.equal(deviceLabel({ vendor: "Private (randomised MAC)" }), "Unknown device");
    assert.equal(deviceKind({ isGateway: true, vendor: "Intel" }), "router");
    assert.equal(deviceKind({ hostname: "laserjet-office" }), "printer");
    assert.equal(deviceKind({ vendor: "Synology Inc." }), "nas");
  });

  it("parses valid time ranges and defaults invalid ones to 1h", () => {
    assert.equal(parseRange("24h"), "24h");
    assert.equal(parseRange("7d"), "7d");
    assert.equal(parseRange("invalid"), "1h");
    assert.equal(parseRange(["1h"]), "1h");
    assert.equal(parseRange(undefined), "1h");
  });

  it("computes healthScore and healthLabel", () => {
    assert.equal(healthScore({ online: false, gwRtt: null, inetRtt: null, highAlerts: 0, mediumAlerts: 0 }), null);
    assert.deepEqual(healthLabel(null), { label: "No data", tone: "neutral" });

    const perfect = healthScore({ online: true, gwRtt: 2, inetRtt: 15, inetLoss: 0, highAlerts: 0, mediumAlerts: 0 });
    assert.equal(perfect, 100);
    assert.deepEqual(healthLabel(perfect), { label: "Excellent", tone: "ok" });

    const degraded = healthScore({ online: false, gwRtt: 50, inetRtt: 120, inetLoss: 10, highAlerts: 3, mediumAlerts: 2 });
    assert.ok(degraded !== null && degraded < 50);
    assert.deepEqual(healthLabel(degraded), { label: "Poor", tone: "bad" });
  });

  it("derives requestOrigin safely from proxy headers", () => {
    const h = (entries: Record<string, string>) => ({
      get: (name: string) => entries[name.toLowerCase()] ?? null,
    });
    assert.equal(
      requestOrigin(h({ "x-forwarded-proto": "https, http", "x-forwarded-host": "netwatch.example, internal", host: "localhost:3000" })),
      "https://netwatch.example",
    );
    assert.equal(requestOrigin(h({ "x-forwarded-proto": "javascript", host: "127.0.0.1:3000" })), "http://127.0.0.1:3000");
    assert.equal(requestOrigin(h({})), "http://localhost:3000");
  });
});
