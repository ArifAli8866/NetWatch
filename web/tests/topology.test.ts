import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildTopologyLayout,
  filterCounts,
  groupOf,
  linkHealth,
  matchesFilter,
  matchesSearch,
  MIN_SEP,
  shortLabel,
  visibleDevices,
  type LayoutMode,
  type TopoDevice,
  type TopologyLayout,
} from "@/lib/topology";

let nextId = 1;
function dev(over: Partial<TopoDevice> = {}): TopoDevice {
  const id = nextId++;
  return {
    id,
    ip: `192.168.1.${(id % 250) + 2}`,
    mac: `aa:bb:cc:00:${(id >> 8).toString(16).padStart(2, "0")}:${(id & 255).toString(16).padStart(2, "0")}`,
    vendor: null,
    hostname: null,
    name: null,
    trusted: true,
    isGateway: false,
    blocked: false,
    status: "up",
    lastRtt: 5,
    lastLoss: 0,
    uptime: 100,
    openPorts: 0,
    riskyPorts: 0,
    ...over,
  };
}

const gateway = () => dev({ isGateway: true, ip: "192.168.1.1", vendor: "TP-Link Technologies", hostname: "router" });

/** A realistic mixed LAN: phones, laptops, IoT, printers, servers, unknowns. */
function lan(n: number): TopoDevice[] {
  const kinds = [
    { vendor: "Apple", hostname: "Farhans-iPhone" },
    { vendor: "Dell", hostname: "lab-pc" },
    { vendor: "Espressif", hostname: "smart-plug" },
    { vendor: "Hewlett Packard", hostname: "laserjet" },
    { vendor: "Synology", hostname: "nas" },
    { vendor: null, hostname: null },
    { vendor: "Hikvision", hostname: "door-cam" },
  ];
  return [gateway(), ...Array.from({ length: n }, (_, i) => dev(kinds[i % kinds.length]))];
}

function minDistance(layout: TopologyLayout): number {
  let min = Infinity;
  const pts = [layout.gateway, ...layout.nodes];
  for (let i = 0; i < pts.length; i++)
    for (let j = i + 1; j < pts.length; j++) min = Math.min(min, Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y));
  return min;
}

function assertSane(layout: TopologyLayout, expectedNodes: number) {
  assert.equal(layout.nodes.length, expectedNodes);
  const nums = [layout.width, layout.height, layout.gateway.x, layout.gateway.y, layout.wan.x, layout.wan.y];
  for (const n of layout.nodes) nums.push(n.x, n.y);
  for (const g of layout.groups) nums.push(g.x, g.y, g.box.x, g.box.y, g.box.w, g.box.h);
  assert.ok(nums.every(Number.isFinite), "no NaN or Infinity");
  // gateway in the middle, WAN straight above it
  assert.ok(Math.abs(layout.gateway.x - layout.width / 2) <= 1, "gateway centred horizontally");
  assert.ok(Math.abs(layout.gateway.y - layout.height / 2) <= 1, "gateway centred vertically");
  assert.equal(layout.wan.x, layout.gateway.x);
  assert.ok(layout.wan.y < layout.gateway.y);
  // everything inside the canvas
  for (const n of layout.nodes) {
    assert.ok(n.x > 0 && n.x < layout.width && n.y > 0 && n.y < layout.height, `node ${n.device.id} inside canvas`);
  }
  assert.ok(layout.wan.y > 0);
}

const MODES: LayoutMode[] = ["radial", "grouped"];

describe("buildTopologyLayout", () => {
  for (const mode of MODES) {
    for (const n of [0, 1, 2, 7, 25, 80, 200]) {
      it(`${mode}: ${n} devices — finite, centred, nodes at least MIN_SEP apart`, () => {
        const layout = buildTopologyLayout(lan(n), mode);
        assertSane(layout, n);
        if (n > 0) assert.ok(minDistance(layout) >= MIN_SEP - 0.5, `min distance ${minDistance(layout).toFixed(1)}`);
      });
    }

    it(`${mode}: works without a gateway device`, () => {
      const layout = buildTopologyLayout([dev(), dev()], mode);
      assert.equal(layout.gateway.device, null);
      assertSane(layout, 2);
    });
  }

  it("radial: adds rings instead of squeezing nodes together", () => {
    const small = buildTopologyLayout(lan(5), "radial");
    const big = buildTopologyLayout(lan(60), "radial");
    const radius = (l: TopologyLayout) => Math.max(...l.nodes.map((n) => Math.hypot(n.x - l.gateway.x, n.y - l.gateway.y)));
    assert.ok(radius(big) > radius(small) + 90);
  });

  it("grouped: one cluster per device type, with the right counts", () => {
    const layout = buildTopologyLayout(lan(14), "grouped");
    const byKey = Object.fromEntries(layout.groups.map((g) => [g.key, g.count]));
    assert.deepEqual(byKey, { computers: 2, phones: 2, iot: 4, printers: 2, servers: 2, other: 2 });
    for (const n of layout.nodes) {
      const g = layout.groups.find((x) => x.key === n.group)!;
      assert.ok(n.x >= g.box.x && n.x <= g.box.x + g.box.w && n.y >= g.box.y && n.y <= g.box.y + g.box.h, "node inside its cluster");
    }
  });

  it("grouped: cluster boxes never overlap each other or the gateway", () => {
    const l = buildTopologyLayout(lan(60), "grouped");
    const boxes = l.groups.map((g) => g.box);
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i];
      const insideGw = l.gateway.x > a.x && l.gateway.x < a.x + a.w && l.gateway.y > a.y && l.gateway.y < a.y + a.h;
      assert.ok(!insideGw, "gateway outside every cluster");
      for (let j = i + 1; j < boxes.length; j++) {
        const b = boxes[j];
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        assert.ok(!overlap, `clusters ${l.groups[i].key} and ${l.groups[j].key} overlap`);
      }
    }
  });

  it("puts phones, IoT and servers in the right groups", () => {
    assert.equal(groupOf("phone"), "phones");
    assert.equal(groupOf("camera"), "iot");
    assert.equal(groupOf("nas"), "servers");
    assert.equal(groupOf("unknown"), "other");
  });
});

describe("filters and search", () => {
  const devices = [
    gateway(),
    dev({ hostname: "Farhans-iPhone", vendor: "Apple", mac: "3c:07:54:12:34:56", ip: "192.168.1.20" }),
    dev({ status: "down", hostname: "old-laptop" }),
    dev({ trusted: false, name: "Guest TV" }),
    dev({ riskyPorts: 2, openPorts: 5, ip: "192.168.1.40" }),
    dev({ blocked: true, trusted: false, ip: "192.168.1.66" }),
  ];

  it("status, trust, risk and block filters", () => {
    const d = devices.slice(1);
    assert.equal(d.filter((x) => matchesFilter(x, "online")).length, 4);
    assert.equal(d.filter((x) => matchesFilter(x, "offline")).length, 1);
    assert.equal(d.filter((x) => matchesFilter(x, "untrusted")).length, 2);
    assert.equal(d.filter((x) => matchesFilter(x, "risky")).length, 1);
    assert.equal(d.filter((x) => matchesFilter(x, "blocked")).length, 1);
    assert.equal(d.filter((x) => matchesFilter(x, "all")).length, 5);
  });

  it("counts skip the gateway and follow the search text", () => {
    assert.deepEqual(filterCounts(devices), { all: 5, online: 4, offline: 1, untrusted: 2, risky: 1, blocked: 1 });
    assert.equal(filterCounts(devices, "iphone").all, 1);
  });

  it("searches ip, mac, hostname, name and vendor, ignoring case", () => {
    const phone = devices[1];
    for (const q of ["192.168.1.20", "IPHONE", "apple", "3c:07:54", "3C-07-54-12", "3c0754"]) {
      assert.ok(matchesSearch(phone, q), q);
    }
    assert.ok(matchesSearch(devices[3], "guest"));
    assert.ok(!matchesSearch(phone, "samsung"));
    assert.ok(matchesSearch(phone, "  "), "empty search matches everything");
  });

  it("short searches don't match every MAC", () => {
    assert.ok(!matchesSearch(dev({ mac: "aa:bb:cc:dd:ee:ff", ip: "10.0.0.9" }), "ab"));
  });

  it("visibleDevices never includes the gateway", () => {
    assert.equal(visibleDevices(devices, "all", "").length, 5);
    assert.deepEqual(visibleDevices(devices, "blocked", "").map((d) => d.ip), ["192.168.1.66"]);
    assert.deepEqual(visibleDevices(devices, "all", "router"), []);
  });
});

describe("link health and labels", () => {
  it("green < 20 ms, amber < 80 ms, red otherwise, grey when offline", () => {
    assert.equal(linkHealth({ status: "up", lastRtt: 4, lastLoss: 0 }), "good");
    assert.equal(linkHealth({ status: "up", lastRtt: 45, lastLoss: 0 }), "fair");
    assert.equal(linkHealth({ status: "up", lastRtt: 150, lastLoss: 0 }), "poor");
    assert.equal(linkHealth({ status: "up", lastRtt: 4, lastLoss: 30 }), "poor");
    assert.equal(linkHealth({ status: "up", lastRtt: 4, lastLoss: 10 }), "fair");
    assert.equal(linkHealth({ status: "down", lastRtt: 4, lastLoss: 0 }), "down");
    assert.equal(linkHealth({ status: "up", lastRtt: null, lastLoss: null }), "unknown");
  });

  it("shortens long labels", () => {
    assert.equal(shortLabel("Farhans-MacBook-Pro-2024"), "Farhans-MacBo…");
    assert.equal(shortLabel("router"), "router");
  });
});
