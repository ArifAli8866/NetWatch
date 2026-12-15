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

export type DeviceKind = "router" | "phone" | "laptop" | "printer" | "tv" | "camera" | "iot" | "nas" | "server" | "unknown";

/** Best-effort device type from vendor/hostname, for a friendly icon. */
export function deviceKind(d: { isGateway?: boolean; vendor?: string | null; hostname?: string | null; name?: string | null }): DeviceKind {
  if (d.isGateway) return "router";
  const s = `${d.name ?? ""} ${d.hostname ?? ""} ${d.vendor ?? ""}`.toLowerCase();
  const has = (...k: string[]) => k.some((x) => s.includes(x));
  if (has("router", "gateway", "gpon", "tp-link", "tplink", "netgear", "mikrotik", "ubiquiti", "zte", "d-link")) return "router";
  if (has("printer", "laserjet", "hewlett", "canon", "epson", "brother", "jetdirect")) return "printer";
  if (has("hikvision", "dahua", "camera", "cam-", "-cam", "ipcam", "reolink")) return "camera";
  if (has("tv", "lg electronics", "sony", "roku", "chromecast", "firetv", "bravia", "tcl")) return "tv";
  if (has("synology", "qnap", "nas", "western digital")) return "nas";
  if (has("raspberry", "espressif", "tuya", "plug", "nest", "sonoff", "shelly", "iot", "esp32", "esp8266")) return "iot";
  if (has("iphone", "ipad", "android", "galaxy", "xiaomi", "redmi", "oppo", "vivo", "oneplus", "huawei", "honor", "realme", "private (randomised", "phone")) return "phone";
  if (has("server", "proxmox", "vmware", "qemu", "virtualbox", "hyper-v")) return "server";
  if (has("intel", "dell", "lenovo", "asus", "acer", "msi", "realtek", "microsoft", "macbook", "laptop", "desktop", "-pc", "pc-", "apple", "gigabyte", "netwatch")) return "laptop";
  return "unknown";
}

/** 0–100 network health score from live measurements (null when no data). */
export function healthScore(input: {
  online: boolean;
  gwRtt?: number | null;
  inetRtt?: number | null;
  inetLoss?: number | null;
  highAlerts: number;
  mediumAlerts: number;
}): number | null {
  if (!input.online && input.gwRtt == null && input.inetRtt == null) return null;
  let score = 100;
  score -= Math.min(30, (input.inetLoss ?? 0) * 1.5);
  if (input.gwRtt != null && input.gwRtt > 20) score -= Math.min(20, (input.gwRtt - 20) / 2);
  if (input.inetRtt != null && input.inetRtt > 80) score -= Math.min(15, (input.inetRtt - 80) / 4);
  score -= Math.min(30, input.highAlerts * 8);
  score -= Math.min(10, input.mediumAlerts * 1);
  if (!input.online) score -= 15;
  return Math.max(0, Math.round(score));
}

export function requestOrigin(h: { get(name: string): string | null }) {
  const proto = (h.get("x-forwarded-proto") ?? "http").split(",")[0].trim() || "http";
  const host = h.get("x-forwarded-host")?.split(",")[0].trim() || h.get("host")?.trim() || "localhost:3000";
  return `${proto === "https" ? "https" : "http"}://${host}`;
}

export function healthLabel(score: number | null) {
  if (score == null) return { label: "No data", tone: "neutral" as const };
  if (score >= 85) return { label: "Excellent", tone: "ok" as const };
  if (score >= 70) return { label: "Good", tone: "ok" as const };
  if (score >= 50) return { label: "Fair", tone: "warn" as const };
  return { label: "Poor", tone: "bad" as const };
}
