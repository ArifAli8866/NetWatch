// Shared network helpers (safe for client and server).

export const RISKY_PORTS: Record<number, string> = {
  21: "FTP sends credentials in clear text",
  23: "Telnet sends everything in clear text",
  69: "TFTP has no authentication",
  135: "MS-RPC is a common attack surface",
  139: "NetBIOS exposes file sharing",
  445: "SMB is targeted by worms (e.g. WannaCry)",
  1433: "Database exposed on the network",
  3306: "Database exposed on the network",
  3389: "RDP is brute-forced and exploited",
  5900: "VNC often has weak authentication",
  6379: "Redis is often unauthenticated",
  27017: "MongoDB is often unauthenticated",
};

export const isRiskyPort = (p: number) => p in RISKY_PORTS;

export const ALERT_LABELS: Record<string, string> = {
  arp_spoof: "ARP spoofing",
  port_scan: "Port scan",
  syn_flood: "SYN flood",
  icmp_flood: "ICMP flood",
  unknown_device: "Unknown device",
  rogue_dhcp: "Rogue DHCP server",
};

export function formatBits(bitsPerSecond: number) {
  const units = ["bps", "Kbps", "Mbps", "Gbps"];
  let v = bitsPerSecond;
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return `${v < 10 && i > 0 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

export function formatBitsShort(bps: number) {
  if (bps >= 1e9) return `${+(bps / 1e9).toFixed(1)}G`;
  if (bps >= 1e6) return `${+(bps / 1e6).toFixed(1)}M`;
  if (bps >= 1e3) return `${Math.round(bps / 1e3)}K`;
  return `${Math.round(bps)}`;
}

/** Human-friendly device name: custom name, hostname, vendor, or "Unknown device". */
export function deviceLabel(d: { name?: string | null; hostname?: string | null; vendor?: string | null }) {
  return d.name || d.hostname || (d.vendor && !d.vendor.startsWith("Private") ? d.vendor : null) || "Unknown device";
}

export function formatBytes(bytes: number) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 && i > 0 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

export function timeAgo(d: Date | string | null | undefined) {
  if (!d) return "never";
  const s = Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export const RANGES = {
  "1h": { seconds: 3600, bucket: 60, label: "1 hour" },
  "6h": { seconds: 6 * 3600, bucket: 300, label: "6 hours" },
  "24h": { seconds: 86400, bucket: 900, label: "24 hours" },
  "7d": { seconds: 7 * 86400, bucket: 3600, label: "7 days" },
} as const;
export type RangeKey = keyof typeof RANGES;
export const parseRange = (r?: string | string[]): RangeKey =>
  typeof r === "string" && r in RANGES ? (r as RangeKey) : "1h";
