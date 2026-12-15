// Shared client/server types and constants for auto-defence, timed blocks, and baseline drift.

export const AUTO_DEFENCE_TYPES = [
  "arp_spoof",
  "syn_flood",
  "icmp_flood",
  "port_scan",
  "rogue_dhcp",
] as const;

export type AutoDefenceType = (typeof AUTO_DEFENCE_TYPES)[number];

export const BLOCK_DURATIONS = [
  { minutes: 0, label: "Permanent" },
  { minutes: 15, label: "15 minutes" },
  { minutes: 60, label: "1 hour" },
  { minutes: 1440, label: "24 hours" },
] as const;

export type AutoDefencePolicy = {
  enabled: boolean;
  durationMinutes: number;
  types: AutoDefenceType[];
};

export const DEFAULT_AUTO_DEFENCE: AutoDefencePolicy = {
  enabled: false,
  durationMinutes: 15,
  types: ["arp_spoof", "syn_flood", "icmp_flood", "port_scan"],
};

export type TimedBlockEntry = {
  expiresAt: string;
  mac?: string | null;
};

export type TimedBlockMap = Record<string, TimedBlockEntry>;

export type BaselineDevice = {
  ip: string;
  name: string;
  ports: number[];
};

export type SecurityBaseline = {
  capturedAt: string;
  devices: Record<string, BaselineDevice>;
};
