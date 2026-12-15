/**
 * Pure layout, grouping and filter helpers for the Topology explorer (/dashboard/topology).
 *
 * No React and no database here, so everything can be unit-tested in plain Node
 * (web/tests/topology.test.ts). Coordinates are SVG user units with the gateway exactly in
 * the middle of the canvas.
 *
 * How labels are kept apart: every device is drawn as a node with its label underneath and a
 * small latency pill at its top-right. That block fits in a CELL_W x CELL_H box, so placing node
 * centres at least that far apart means no two blocks overlap:
 *  - radial: rings grow outwards; each ring holds only as many nodes as fit around it with
 *    ARC_GAP units between neighbours, and rings are RING_GAP apart;
 *  - grouped: each device type gets a grid cluster; clusters sit on a circle around the gateway
 *    whose radius grows until no two clusters (nor the gateway) touch.
 */
import { deviceKind, type DeviceKind } from "@/lib/net";

/** The device fields the topology needs. getDevices() rows (DeviceRow) have all of them. */
export interface TopoDevice {
  id: number;
  ip: string;
  mac: string;
  vendor: string | null;
  hostname: string | null;
  name: string | null;
  trusted: boolean;
  isGateway: boolean;
  blocked: boolean;
  status: string;
  lastRtt: number | null;
  lastLoss: number | null;
  uptime: number | null;
  openPorts: number;
  riskyPorts: number;
}

export type LayoutMode = "radial" | "grouped";
export type TopoFilter = "all" | "online" | "offline" | "untrusted" | "risky" | "blocked";
export type GroupKey = "network" | "computers" | "phones" | "iot" | "printers" | "servers" | "other";
export type LinkHealth = "good" | "fair" | "poor" | "down" | "unknown";

export interface LayoutNode {
  device: TopoDevice;
  kind: DeviceKind;
  group: GroupKey;
  x: number;
  y: number;
}

export interface LayoutGroup {
  key: GroupKey;
  label: string;
  count: number;
  /** where the cluster header text goes */
  x: number;
  y: number;
  /** cluster box, for a subtle background */
  box: { x: number; y: number; w: number; h: number };
}

export interface TopologyLayout {
  mode: LayoutMode;
  width: number;
  height: number;
  gateway: { x: number; y: number; device: TopoDevice | null };
  wan: { x: number; y: number };
  nodes: LayoutNode[];
  groups: LayoutGroup[];
}

// ---------------------------------------------------------------- geometry constants
export const NODE_R = 16; // node circle radius
export const GATEWAY_R = 30;
export const CELL_W = 116; // width of a node + label block (label cut to ~14 chars)
export const CELL_H = 92; // height of a node + pill + two label lines
/** Smallest distance between two node centres in any layout. */
export const MIN_SEP = CELL_H;
const RING_GAP = 100; // distance between radial rings (> MIN_SEP)
const ARC_GAP = CELL_W; // distance between neighbours along a ring
const FIRST_RING = 170; // inner ring radius: clears the gateway and its label
const GATEWAY_CLEAR = 110; // grouped mode: free space kept around the gateway
const CLUSTER_GAP = 40; // grouped mode: space between two clusters
const HEADER_H = 26; // grouped mode: cluster title above its grid
const PAD = 40; // empty border around the drawing
const LABEL_BELOW = 50; // a node's label ends this far below its centre
const LABEL_HALF_W = 58;

// ---------------------------------------------------------------- grouping
export const GROUPS: { key: GroupKey; label: string; kinds: DeviceKind[] }[] = [
  { key: "network", label: "Network", kinds: ["router"] },
  { key: "computers", label: "Computers", kinds: ["laptop"] },
  { key: "phones", label: "Phones", kinds: ["phone"] },
  { key: "iot", label: "IoT & cameras", kinds: ["iot", "camera", "tv"] },
  { key: "printers", label: "Printers", kinds: ["printer"] },
  { key: "servers", label: "Servers & storage", kinds: ["server", "nas"] },
  { key: "other", label: "Other", kinds: ["unknown"] },
];

export function groupOf(kind: DeviceKind): GroupKey {
  return GROUPS.find((g) => g.kinds.includes(kind))?.key ?? "other";
}

// ---------------------------------------------------------------- filters & search
export const FILTERS: { key: TopoFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "online", label: "Online" },
  { key: "offline", label: "Offline" },
  { key: "untrusted", label: "Untrusted" },
  { key: "risky", label: "Risky ports" },
  { key: "blocked", label: "Blocked" },
];

export function matchesFilter(d: TopoDevice, f: TopoFilter): boolean {
  switch (f) {
    case "online":
      return d.status === "up";
    case "offline":
      return d.status !== "up";
    case "untrusted":
      return !d.trusted;
    case "risky":
      return d.riskyPorts > 0;
    case "blocked":
      return d.blocked;
    default:
      return true;
  }
}

const macDigits = (s: string) => s.toLowerCase().replace(/[^0-9a-f]/g, "");

/** Case-insensitive search over IP, MAC (any separator), hostname, name and vendor. */
export function matchesSearch(d: TopoDevice, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const fields = [d.ip, d.mac, d.hostname, d.name, d.vendor];
  if (fields.some((f) => f && f.toLowerCase().includes(q))) return true;
  const qMac = macDigits(q);
  // "aabbcc" or "aa-bb-cc" finds aa:bb:cc:… ; needs 4+ hex digits so "1" or "a" don't match every MAC
  return qMac.length >= 4 && qMac.length === q.replace(/[\s:.-]/g, "").length && macDigits(d.mac).includes(qMac);
}

/** The devices drawn around the gateway (the gateway itself is always drawn as the hub). */
export function visibleDevices(devices: TopoDevice[], filter: TopoFilter, query: string): TopoDevice[] {
  return devices.filter((d) => !d.isGateway && matchesFilter(d, filter) && matchesSearch(d, query));
}

/** How many non-gateway devices each filter pill would show (search applied). */
export function filterCounts(devices: TopoDevice[], query = ""): Record<TopoFilter, number> {
  const base = devices.filter((d) => !d.isGateway && matchesSearch(d, query));
  return Object.fromEntries(FILTERS.map(({ key }) => [key, base.filter((d) => matchesFilter(d, key)).length])) as Record<
    TopoFilter,
    number
  >;
}

/** Link colour class from the last latency/loss: green < 20 ms, amber < 80 ms, red above, grey when offline. */
export function linkHealth(d: Pick<TopoDevice, "status" | "lastRtt" | "lastLoss">): LinkHealth {
  if (d.status !== "up") return "down";
  if ((d.lastLoss ?? 0) >= 20) return "poor";
  if (d.lastRtt == null) return "unknown";
  if (d.lastRtt < 20 && (d.lastLoss ?? 0) < 5) return "good";
  if (d.lastRtt < 80) return "fair";
  return "poor";
}

// ---------------------------------------------------------------- layouts
type Pt = { x: number; y: number };

/** Rings of nodes around (0, 0); each ring holds only as many nodes as fit with ARC_GAP spacing. */
function radialPositions(n: number): Pt[] {
  const pts: Pt[] = [];
  let ring = 0;
  while (pts.length < n) {
    const r = FIRST_RING + ring * RING_GAP;
    const capacity = Math.max(1, Math.floor((2 * Math.PI * r) / ARC_GAP));
    const count = Math.min(capacity, n - pts.length);
    // spread over the whole circle; the half step keeps nodes off the straight line up to the WAN,
    // and odd rings are turned a little more so labels on neighbouring rings don't line up
    const turn = ring % 2 ? 0.25 : 0.5;
    for (let i = 0; i < count; i++) {
      const a = -Math.PI / 2 + ((i + turn) / count) * 2 * Math.PI;
      pts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
    }
    ring++;
  }
  return pts;
}

interface Cluster {
  key: GroupKey;
  label: string;
  devices: TopoDevice[];
  cols: number;
  rows: number;
  w: number;
  h: number;
  r: number; // radius of the circle around the whole cluster box
  cx: number;
  cy: number;
}

function clusterLayout(devices: TopoDevice[]): { nodes: LayoutNode[]; groups: LayoutGroup[] } {
  const clusters: Cluster[] = [];
  for (const g of GROUPS) {
    const members = devices.filter((d) => groupOf(deviceKind(d)) === g.key);
    if (!members.length) continue;
    const cols = Math.ceil(Math.sqrt(members.length));
    const rows = Math.ceil(members.length / cols);
    const w = cols * CELL_W;
    const h = rows * CELL_H + HEADER_H;
    clusters.push({ key: g.key, label: g.label, devices: members, cols, rows, w, h, r: Math.hypot(w, h) / 2, cx: 0, cy: 0 });
  }
  if (clusters.length === 1) {
    // one cluster: straight below the gateway
    clusters[0].cy = GATEWAY_CLEAR + clusters[0].r;
  } else if (clusters.length > 1) {
    // each cluster gets a slice of the circle proportional to its size, then the circle grows
    // until every pair of clusters, and every cluster and the gateway, are clear of each other
    const share = clusters.map((c) => 2 * c.r + CLUSTER_GAP);
    const total = share.reduce((a, b) => a + b, 0);
    let R = Math.max(total / (2 * Math.PI), GATEWAY_CLEAR + Math.max(...clusters.map((c) => c.r)));
    const place = () => {
      let acc = 0;
      clusters.forEach((c, i) => {
        const a = Math.PI / 2 - ((acc + share[i] / 2) / total) * 2 * Math.PI; // start below, go round
        acc += share[i];
        c.cx = Math.cos(a) * R;
        c.cy = Math.sin(a) * R;
      });
    };
    const clear = () =>
      clusters.every(
        (a, i) =>
          Math.hypot(a.cx, a.cy) >= GATEWAY_CLEAR + a.r &&
          clusters.every((b, j) => j <= i || Math.hypot(a.cx - b.cx, a.cy - b.cy) >= a.r + b.r + CLUSTER_GAP),
      );
    place();
    for (let guard = 0; guard < 60 && !clear(); guard++) {
      R *= 1.08;
      place();
    }
  }

  const nodes: LayoutNode[] = [];
  const groups: LayoutGroup[] = [];
  for (const c of clusters) {
    const left = c.cx - c.w / 2;
    const top = c.cy - c.h / 2;
    c.devices.forEach((d, i) => {
      const col = i % c.cols;
      const row = Math.floor(i / c.cols);
      // a short last row is centred under the full rows
      const inRow = row === c.rows - 1 ? c.devices.length - row * c.cols : c.cols;
      const rowLeft = left + ((c.cols - inRow) * CELL_W) / 2;
      nodes.push({
        device: d,
        kind: deviceKind(d),
        group: c.key,
        x: rowLeft + col * CELL_W + CELL_W / 2,
        y: top + HEADER_H + row * CELL_H + 34, // 34: room for the latency pill above the node
      });
    });
    groups.push({
      key: c.key,
      label: c.label,
      count: c.devices.length,
      x: c.cx,
      y: top + 16,
      box: { x: left - 8, y: top, w: c.w + 16, h: c.h },
    });
  }
  return { nodes, groups };
}

/**
 * Place the gateway, the internet (WAN) and every device for one layout mode.
 * Pass all devices (e.g. from visibleDevices() plus the gateway): the first isGateway device
 * becomes the hub; if there is none, an empty hub is drawn.
 */
export function buildTopologyLayout(devices: TopoDevice[], mode: LayoutMode): TopologyLayout {
  const gateway = devices.find((d) => d.isGateway) ?? null;
  const others = devices.filter((d) => d !== gateway && !d.isGateway);

  let nodes: LayoutNode[];
  let groups: LayoutGroup[] = [];
  if (mode === "grouped") {
    ({ nodes, groups } = clusterLayout(others));
  } else {
    const pts = radialPositions(others.length);
    nodes = others.map((d, i) => ({ device: d, kind: deviceKind(d), group: groupOf(deviceKind(d)), ...pts[i] }));
  }

  // canvas: big enough for every node + label + cluster box, symmetric so the gateway is centred
  let halfW = GATEWAY_R + LABEL_HALF_W;
  let up = GATEWAY_R;
  let down = GATEWAY_R + LABEL_BELOW;
  for (const n of nodes) {
    halfW = Math.max(halfW, Math.abs(n.x) + LABEL_HALF_W);
    up = Math.max(up, -(n.y - NODE_R - 22)); // pill sits up to ~22 units above the circle
    down = Math.max(down, n.y + LABEL_BELOW);
  }
  for (const g of groups) {
    halfW = Math.max(halfW, Math.abs(g.box.x), Math.abs(g.box.x + g.box.w));
    up = Math.max(up, -g.box.y);
    down = Math.max(down, g.box.y + g.box.h);
  }
  const wanY = -(up + 50); // the internet sits above everything
  const halfH = Math.max(-wanY + 30, down) + PAD;
  halfW += PAD;

  // rounded to 0.1 so the server (Node) and the browser produce exactly the same numbers:
  // their Math.cos/sin can differ in the last digits, which React reports as a hydration mismatch
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const shift = (p: Pt) => ({ x: r1(p.x + halfW), y: r1(p.y + halfH) });
  return {
    mode,
    width: Math.round(halfW * 2),
    height: Math.round(halfH * 2),
    gateway: { ...shift({ x: 0, y: 0 }), device: gateway },
    wan: shift({ x: 0, y: wanY }),
    nodes: nodes.map((n) => ({ ...n, ...shift(n) })),
    groups: groups.map((g) => ({ ...g, ...shift(g), box: { ...g.box, ...shift(g.box) } })),
  };
}

/** Short label for a node, cut so it fits its CELL_W box. */
export function shortLabel(text: string, max = 14): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
