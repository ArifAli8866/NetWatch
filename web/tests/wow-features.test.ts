import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeSecurityAudit } from "@/lib/security-audit";
import { parseDnsOutput, parsePingOutput, parseTracerouteOutput } from "@/lib/tool-parsers";

describe("diagnostic output parsers", () => {
  it("parses Linux and Windows ping outputs", () => {
    const linux = [
      "PING 1.1.1.1 (1.1.1.1) 56(84) bytes of data.",
      "64 bytes from 1.1.1.1: icmp_seq=1 ttl=57 time=12.4 ms",
      "64 bytes from 1.1.1.1: icmp_seq=2 ttl=57 time=14.0 ms",
      "",
      "--- 1.1.1.1 ping statistics ---",
      "4 packets transmitted, 2 received, 50% packet loss, time 3005ms",
      "rtt min/avg/max/mdev = 12.400/13.200/14.000/0.800 ms",
    ].join("\n");
    assert.deepEqual(parsePingOutput(linux), {
      sent: 4,
      received: 2,
      lossPct: 50,
      minMs: 12.4,
      avgMs: 13.2,
      maxMs: 14,
    });

    const win = [
      "Pinging 8.8.8.8 with 32 bytes of data:",
      "Reply from 8.8.8.8: bytes=32 time=18ms TTL=115",
      "Ping statistics for 8.8.8.8:",
      "    Packets: Sent = 4, Received = 4, Lost = 0 (0% loss),",
      "    Minimum = 16ms, Maximum = 22ms, Average = 18ms",
    ].join("\r\n");
    assert.deepEqual(parsePingOutput(win), {
      sent: 4,
      received: 4,
      lossPct: 0,
      minMs: 16,
      avgMs: 18,
      maxMs: 22,
    });
    assert.equal(parsePingOutput(""), null);
  });

  it("parses Linux traceroute, tracepath, and Windows tracert hops including timeouts", () => {
    const trace = [
      "traceroute to 1.1.1.1 (1.1.1.1), 20 hops max, 60 byte packets",
      " 1  192.168.1.1  1.42 ms",
      " 2  *",
      " 3  10.20.0.1  8.50 ms  9.50 ms",
      " 4  Request timed out.",
    ].join("\n");
    const hops = parseTracerouteOutput(trace);
    assert.equal(hops.length, 4);
    assert.deepEqual(hops[0], { hop: 1, host: "192.168.1.1", rtts: [1.42], avgMs: 1.4, timedOut: false });
    assert.equal(hops[1].timedOut, true);
    assert.deepEqual(hops[2], { hop: 3, host: "10.20.0.1", rtts: [8.5, 9.5], avgMs: 9, timedOut: false });
    assert.equal(hops[3].timedOut, true);
  });

  it("parses Scapy DNS lookup records cleanly", () => {
    const dnsOut = [
      ";; server 1.1.1.1  status NOERROR  time 7.8 ms",
      ";; QUESTION: example.com IN A",
      "",
      "example.com.                                300  IN A      93.184.216.34",
      "example.com.                                300  IN A      93.184.216.35",
    ].join("\n");
    const parsed = parseDnsOutput(dnsOut);
    assert.ok(parsed);
    assert.equal(parsed.server, "1.1.1.1");
    assert.equal(parsed.status, "NOERROR");
    assert.equal(parsed.latencyMs, 7.8);
    assert.equal(parsed.records.length, 2);
    assert.deepEqual(parsed.records[0], { name: "example.com.", ttl: 300, rtype: "A", value: "93.184.216.34" });
  });
});

describe("security posture audit & baseline drift", () => {
  it("scores grade A when gateway ARP is pinned, baseline matches, and zero risky alerts exist", () => {
    const devices = [
      { id: 1, ip: "192.168.1.1", mac: "aa:bb:cc:00:00:01", name: "Router", status: "up", trusted: true, blocked: false, isGateway: true, openPorts: [80, 443] },
      { id: 2, ip: "192.168.1.20", mac: "aa:bb:cc:00:00:20", name: "Laptop", status: "up", trusted: true, blocked: false, isGateway: false, openPorts: [22] },
    ];
    const audit = computeSecurityAudit({
      devices,
      openAlerts: [],
      arpProtected: true,
      baseline: {
        capturedAt: "2026-12-15T10:00:00.000Z",
        devices: {
          "aa:bb:cc:00:00:01": { ip: "192.168.1.1", name: "Router", ports: [80, 443] },
          "aa:bb:cc:00:00:20": { ip: "192.168.1.20", name: "Laptop", ports: [22] },
        },
      },
    });
    assert.equal(audit.score, 100);
    assert.equal(audit.grade, "A");
    assert.equal(audit.findings.length, 0);
    assert.equal(audit.drift.newDevices.length, 0);
    assert.equal(audit.drift.newRiskyPorts.length, 0);
    assert.equal(audit.drift.macChanges.length, 0);
  });

  it("detects risky ports, missing ARP pinning, untrusted hosts, and baseline drift", () => {
    const audit = computeSecurityAudit({
      devices: [
        { id: 1, ip: "192.168.1.1", mac: "aa:bb:cc:00:00:ff", name: "Router", status: "up", trusted: true, blocked: false, isGateway: true, openPorts: [] },
        { id: 2, ip: "192.168.1.20", mac: "aa:bb:cc:00:00:20", name: "Lab-PC", status: "up", trusted: false, blocked: false, isGateway: false, openPorts: [23, 445] },
        { id: 3, ip: "192.168.1.99", mac: "aa:bb:cc:00:00:99", name: "Rogue", status: "up", trusted: false, blocked: false, isGateway: false, openPorts: [] },
      ],
      openAlerts: [{ id: 10, type: "arp_spoof", severity: "critical", srcIp: "192.168.1.99" }],
      arpProtected: false,
      baseline: {
        capturedAt: "2026-12-15T10:00:00.000Z",
        devices: {
          "aa:bb:cc:00:00:01": { ip: "192.168.1.1", name: "Router", ports: [] },
          "aa:bb:cc:00:00:20": { ip: "192.168.1.20", name: "Lab-PC", ports: [] },
          "aa:bb:cc:00:00:55": { ip: "192.168.1.55", name: "Printer", ports: [9100] },
        },
      },
    });
    assert.ok(audit.score !== null && audit.score < 60);
    assert.equal(audit.drift.newDevices.map((d) => d.ip).sort().join(","), "192.168.1.1,192.168.1.99");
    assert.equal(audit.drift.macChanges.length, 1);
    assert.equal(audit.drift.macChanges[0].ip, "192.168.1.1");
    assert.equal(audit.drift.newRiskyPorts.length, 1);
    assert.deepEqual(audit.drift.newRiskyPorts[0].ports, [23, 445]);
    assert.equal(audit.drift.missingDevices.length, 2);
  });
});
