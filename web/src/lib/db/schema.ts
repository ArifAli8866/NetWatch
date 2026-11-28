import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  timestamp,
  real,
  bigint,
  jsonb,
  index,
  uniqueIndex,
  primaryKey,
} from "drizzle-orm/pg-core";

/** Every row of network data belongs to one account (its private workspace). */
const owner = () => integer("user_id");

export const devices = pgTable(
  "devices",
  {
    id: serial("id").primaryKey(),
    userId: owner(),
    mac: text("mac").notNull(),
    ip: text("ip").notNull(),
    vendor: text("vendor"),
    hostname: text("hostname"),
    name: text("name"),
    tags: text("tags"),
    trusted: boolean("trusted").notNull().default(false),
    isGateway: boolean("is_gateway").notNull().default(false),
    blocked: boolean("blocked").notNull().default(false),
    status: text("status").notNull().default("up"),
    lastRtt: real("last_rtt"),
    lastLoss: real("last_loss"),
    firstSeen: timestamp("first_seen", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastSeen: timestamp("last_seen", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("devices_user_mac").on(t.userId, t.mac)],
);

export const statusChecks = pgTable(
  "status_checks",
  {
    id: serial("id").primaryKey(),
    deviceId: integer("device_id")
      .notNull()
      .references(() => devices.id, { onDelete: "cascade" }),
    ts: timestamp("ts", { withTimezone: true }).notNull().defaultNow(),
    up: boolean("up").notNull(),
  },
  (t) => [index("status_checks_device_ts").on(t.deviceId, t.ts)],
);

export const latencySamples = pgTable(
  "latency_samples",
  {
    id: serial("id").primaryKey(),
    deviceId: integer("device_id").references(() => devices.id, {
      onDelete: "cascade",
    }),
    userId: owner(),
    target: text("target").notNull(),
    ts: timestamp("ts", { withTimezone: true }).notNull().defaultNow(),
    rttMin: real("rtt_min"),
    rttAvg: real("rtt_avg"),
    rttMax: real("rtt_max"),
    jitter: real("jitter"),
    loss: real("loss").notNull().default(0),
    rollup: boolean("rollup").notNull().default(false),
  },
  (t) => [
    index("latency_target_ts").on(t.target, t.ts),
    index("latency_user_ts").on(t.userId, t.ts),
  ],
);

export const portScans = pgTable(
  "port_scans",
  {
    id: serial("id").primaryKey(),
    deviceId: integer("device_id")
      .notNull()
      .references(() => devices.id, { onDelete: "cascade" }),
    port: integer("port").notNull(),
    protocol: text("protocol").notNull().default("tcp"),
    service: text("service"),
    state: text("state").notNull().default("open"),
    risky: boolean("risky").notNull().default(false),
    scannedAt: timestamp("scanned_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("port_scans_device").on(t.deviceId)],
);

export const bandwidthSamples = pgTable(
  "bandwidth_samples",
  {
    id: serial("id").primaryKey(),
    deviceId: integer("device_id").references(() => devices.id, {
      onDelete: "cascade",
    }),
    userId: owner(),
    iface: text("iface"),
    ts: timestamp("ts", { withTimezone: true }).notNull().defaultNow(),
    bytesIn: bigint("bytes_in", { mode: "number" }).notNull().default(0),
    bytesOut: bigint("bytes_out", { mode: "number" }).notNull().default(0),
    intervalS: real("interval_s").notNull().default(5),
    rollup: boolean("rollup").notNull().default(false),
  },
  (t) => [
    index("bandwidth_ts").on(t.ts),
    index("bandwidth_user_ts").on(t.userId, t.ts),
  ],
);

export const protocolSamples = pgTable("protocol_samples", {
  id: serial("id").primaryKey(),
  userId: owner(),
  ts: timestamp("ts", { withTimezone: true }).notNull().defaultNow(),
  tcp: integer("tcp").notNull().default(0),
  udp: integer("udp").notNull().default(0),
  icmp: integer("icmp").notNull().default(0),
  dns: integer("dns").notNull().default(0),
  http: integer("http").notNull().default(0),
  arp: integer("arp").notNull().default(0),
  other: integer("other").notNull().default(0),
});

export const alerts = pgTable(
  "alerts",
  {
    id: serial("id").primaryKey(),
    userId: owner(),
    type: text("type").notNull(),
    severity: text("severity").notNull().default("medium"),
    srcIp: text("src_ip"),
    srcMac: text("src_mac"),
    target: text("target"),
    message: text("message").notNull(),
    status: text("status").notNull().default("open"),
    count: integer("count").notNull().default(1),
    emailed: boolean("emailed").notNull().default(false),
    ts: timestamp("ts", { withTimezone: true }).notNull().defaultNow(),
    lastSeen: timestamp("last_seen", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("alerts_ts").on(t.ts),
    index("alerts_user_ts").on(t.userId, t.ts),
  ],
);

export const actions = pgTable("actions", {
  id: serial("id").primaryKey(),
  userId: owner(),
  type: text("type").notNull(),
  target: text("target"),
  params: jsonb("params"),
  status: text("status").notNull().default("pending"),
  result: jsonb("result"),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
});

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull().default("admin"),
  agentKeyId: text("agent_key_id").unique(),
  agentKey: text("agent_key"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/** Per-workspace key/value settings. user_id 0 holds server-wide values. */
export const settings = pgTable(
  "settings",
  {
    userId: integer("user_id").notNull().default(0),
    key: text("key").notNull(),
    value: jsonb("value"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.key] })],
);

export type Device = typeof devices.$inferSelect;
export type Alert = typeof alerts.$inferSelect;
export type Action = typeof actions.$inferSelect;
export type PortScan = typeof portScans.$inferSelect;
