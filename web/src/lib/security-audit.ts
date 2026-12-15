import { RISKY_PORTS, deviceLabel } from "./net";
import type { SecurityBaseline } from "./defence-policy";

export type AuditDevice = {
  id: number;
  ip: string;
  mac: string;
  name?: string | null;
  hostname?: string | null;
  vendor?: string | null;
  status: string;
  trusted: boolean;
  blocked: boolean;
  isGateway: boolean;
  openPorts: number[];
};

export type AuditAlert = {
  id: number;
  type: string;
  severity: string;
  srcIp?: string | null;
};

export type AuditFinding = {
  id: string;
  severity: "critical" | "high" | "medium" | "low";
  title: string;
  detail: string;
  href: string;
  actionLabel: string;
};

export type BaselineDrift = {
  hasBaseline: boolean;
  capturedAt: string | null;
  newDevices: { id: number; label: string; ip: string; mac: string }[];
  missingDevices: { mac: string; label: string; ip: string }[];
  macChanges: { ip: string; expectedMac: string; actualMac: string; id: number }[];
  newRiskyPorts: { id: number; label: string; ip: string; ports: number[] }[];
};

export type SecurityAuditSummary = {
  score: number | null;
  grade: "A" | "B" | "C" | "D" | "F" | "—";
  tone: "ok" | "warn" | "bad" | "neutral";
  findings: AuditFinding[];
  drift: BaselineDrift;
};

export function gradeFromScore(score: number | null): { grade: SecurityAuditSummary["grade"]; tone: SecurityAuditSummary["tone"] } {
  if (score == null) return { grade: "—", tone: "neutral" };
  if (score >= 90) return { grade: "A", tone: "ok" };
  if (score >= 78) return { grade: "B", tone: "ok" };
  if (score >= 62) return { grade: "C", tone: "warn" };
  if (score >= 45) return { grade: "D", tone: "bad" };
  return { grade: "F", tone: "bad" };
}

export function computeSecurityAudit(input: {
  devices: AuditDevice[];
  openAlerts: AuditAlert[];
  arpProtected: boolean;
  baseline: SecurityBaseline | null;
}): SecurityAuditSummary {
  const { devices, openAlerts, arpProtected, baseline } = input;
  const gateway = devices.find((d) => d.isGateway);

  // Build baseline drift even if devices list is small
  const drift: BaselineDrift = {
    hasBaseline: Boolean(baseline),
    capturedAt: baseline?.capturedAt ?? null,
    newDevices: [],
    missingDevices: [],
    macChanges: [],
    newRiskyPorts: [],
  };

  if (baseline) {
    const byIpBaseline = new Map<string, string>();
    for (const [mac, info] of Object.entries(baseline.devices)) {
      byIpBaseline.set(info.ip, mac);
    }
    const seenMacs = new Set<string>();
    for (const d of devices) {
      seenMacs.add(d.mac);
      const base = baseline.devices[d.mac];
      if (!base) {
        drift.newDevices.push({ id: d.id, label: deviceLabel(d), ip: d.ip, mac: d.mac });
      } else {
        const prevPorts = new Set(base.ports);
        const addedRisky = d.openPorts.filter((p) => p in RISKY_PORTS && !prevPorts.has(p));
        if (addedRisky.length) {
          drift.newRiskyPorts.push({ id: d.id, label: deviceLabel(d), ip: d.ip, ports: addedRisky });
        }
      }
      const expectedMac = byIpBaseline.get(d.ip);
      if (expectedMac && expectedMac !== d.mac) {
        drift.macChanges.push({ ip: d.ip, expectedMac, actualMac: d.mac, id: d.id });
      }
    }
    for (const [mac, info] of Object.entries(baseline.devices)) {
      if (!seenMacs.has(mac)) {
        drift.missingDevices.push({ mac, label: info.name, ip: info.ip });
      }
    }
  }

  if (!devices.length && !openAlerts.length) {
    return {
      score: null,
      grade: "—",
      tone: "neutral",
      findings: [],
      drift,
    };
  }

  let score = 100;
  const findings: AuditFinding[] = [];

  const critAlerts = openAlerts.filter((a) => a.severity === "critical");
  const highAlerts = openAlerts.filter((a) => a.severity === "high");
  if (critAlerts.length || highAlerts.length) {
    score -= Math.min(35, critAlerts.length * 16 + highAlerts.length * 10);
    findings.push({
      id: "high-alerts",
      severity: critAlerts.length ? "critical" : "high",
      title: `${critAlerts.length + highAlerts.length} high/critical open alerts`,
      detail: "Investigate or block attacking IPs directly from Alerts or the Topology radar.",
      href: "/dashboard/alerts?status=open",
      actionLabel: "Review alerts",
    });
  }

  const riskyHosts = devices.filter((d) => d.openPorts.some((p) => p in RISKY_PORTS) && !d.blocked);
  if (riskyHosts.length) {
    score -= Math.min(25, riskyHosts.length * 8);
    const portsList = [...new Set(riskyHosts.flatMap((d) => d.openPorts.filter((p) => p in RISKY_PORTS)))].slice(0, 5);
    findings.push({
      id: "risky-ports",
      severity: "high",
      title: `${riskyHosts.length} device${riskyHosts.length === 1 ? "" : "s"} expose risky ports`,
      detail: `Open ports (${portsList.join(", ")}) invite credential sniffing or lateral movement.`,
      href: "/dashboard/devices",
      actionLabel: "Inspect hosts",
    });
  }

  if (gateway && !arpProtected) {
    score -= 12;
    findings.push({
      id: "arp-unprotected",
      severity: "medium",
      title: "Gateway ARP entry is not pinned",
      detail: `Lock ${gateway.ip} (${gateway.mac}) in Defence to block ARP spoofing on the agent host.`,
      href: "/dashboard/defence",
      actionLabel: "Enable protection",
    });
  }

  const untrustedOnline = devices.filter((d) => !d.trusted && !d.blocked && d.status === "up");
  if (untrustedOnline.length) {
    score -= Math.min(18, untrustedOnline.length * 3);
    findings.push({
      id: "untrusted-hosts",
      severity: "medium",
      title: `${untrustedOnline.length} untrusted online device${untrustedOnline.length === 1 ? "" : "s"}`,
      detail: "Verify unknown hosts on Devices and trust verified equipment.",
      href: "/dashboard/devices",
      actionLabel: "Review devices",
    });
  }

  if (!baseline) {
    score -= 5;
    findings.push({
      id: "no-baseline",
      severity: "low",
      title: "No trusted LAN baseline snapshot",
      detail: "Snapshot your known-good network state in Defence to detect newly joined hosts or newly opened ports.",
      href: "/dashboard/defence",
      actionLabel: "Capture baseline",
    });
  } else if (drift.newDevices.length || drift.newRiskyPorts.length || drift.macChanges.length) {
    score -= Math.min(15, drift.newDevices.length * 4 + drift.newRiskyPorts.length * 6 + drift.macChanges.length * 8);
    findings.push({
      id: "baseline-drift",
      severity: drift.macChanges.length || drift.newRiskyPorts.length ? "high" : "medium",
      title: "Baseline drift detected",
      detail: `${drift.newDevices.length} new host(s), ${drift.newRiskyPorts.length} host(s) with new risky ports, ${drift.macChanges.length} MAC change(s).`,
      href: "/dashboard/defence#baseline",
      actionLabel: "Inspect drift",
    });
  }

  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const { grade, tone } = gradeFromScore(clamped);
  return { score: clamped, grade, tone, findings, drift };
}
