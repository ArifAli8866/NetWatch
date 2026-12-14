"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Search, ShieldCheck, ShieldOff } from "lucide-react";
import { StatusDot, Tag, Empty, DeviceIcon } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { setTrusted } from "@/app/actions";
import { timeAgo, deviceLabel } from "@/lib/net";
import type { DeviceRow } from "@/lib/queries";

const FILTERS = ["all", "online", "offline", "untrusted", "risky"] as const;

export function DeviceTable({ devices, admin }: { devices: DeviceRow[]; admin: boolean }) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return devices.filter((d) => {
      if (filter === "online" && d.status !== "up") return false;
      if (filter === "offline" && d.status === "up") return false;
      if (filter === "untrusted" && d.trusted) return false;
      if (filter === "risky" && !d.riskyPorts) return false;
      if (!needle) return true;
      return [d.ip, d.mac, d.vendor, d.hostname, d.name, d.tags].some((v) => v?.toLowerCase().includes(needle));
    });
  }, [devices, q, filter]);

  const count = (f: (typeof FILTERS)[number]) =>
    devices.filter((d) =>
      f === "all" ? true : f === "online" ? d.status === "up" : f === "offline" ? d.status !== "up" : f === "untrusted" ? !d.trusted : d.riskyPorts > 0,
    ).length;

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="flex flex-wrap gap-1">
          {FILTERS.map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                filter === f ? "bg-panel-2 text-fg" : "text-muted hover:text-fg"
              }`}
            >
              {f} <span className="text-subtle tabular-nums">{count(f)}</span>
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-subtle" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search IP, MAC, vendor…" aria-label="Search devices" className="input py-1.5 pl-8 text-[13px]" />
        </div>
      </div>
      {rows.length === 0 ? (
        <Empty title={devices.length ? "No devices match" : "No devices yet"}>
          {devices.length ? "Try a different filter." : "Start the NetWatch agent on a machine in the LAN to discover devices."}
        </Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Status</th>
                <th>Device</th>
                <th>IP address</th>
                <th>MAC address</th>
                <th className="text-right">Latency</th>
                <th className="text-right">Uptime 24h</th>
                <th>Ports</th>
                <th>Last seen</th>
                {admin ? <th /> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id}>
                  <td><StatusDot up={d.status === "up"} label /></td>
                  <td className="max-w-[300px]">
                    <div className="flex items-center gap-3">
                      <DeviceIcon device={d} />
                      <div className="min-w-0">
                        <Link href={`/dashboard/devices/${d.id}`} className="font-medium hover:underline">
                          {deviceLabel(d)}
                        </Link>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-muted">
                          <span className="truncate">{d.vendor ?? "Unknown vendor"}</span>
                          {d.isGateway ? <Tag tone="accent">Gateway</Tag> : null}
                          {d.trusted ? <Tag tone="ok">Trusted</Tag> : <Tag tone="warn">Untrusted</Tag>}
                          {d.blocked ? <Tag tone="bad">Blocked</Tag> : null}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="mono">{d.ip}</td>
                  <td className="mono text-muted">{d.mac}</td>
                  <td className="text-right tabular-nums">
                    {d.lastRtt != null ? `${d.lastRtt.toFixed(1)} ms` : <span className="text-subtle">—</span>}
                    {d.lastLoss ? <div className="text-xs text-bad">{d.lastLoss.toFixed(0)}% loss</div> : null}
                  </td>
                  <td className="text-right tabular-nums">
                    {d.uptime != null ? (
                      <span className={d.uptime < 90 ? "text-warn" : ""}>{d.uptime.toFixed(1)}%</span>
                    ) : (
                      <span className="text-subtle">—</span>
                    )}
                  </td>
                  <td>
                    {d.openPorts ? (
                      <span className="text-[13px] tabular-nums">
                        {d.openPorts} open
                        {d.riskyPorts ? <span className="ml-1.5"><Tag tone="bad">{d.riskyPorts} risky</Tag></span> : null}
                      </span>
                    ) : (
                      <span className="text-subtle">—</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap text-muted">{timeAgo(d.lastSeen)}</td>
                  {admin ? (
                    <td className="text-right">
                      <ActionButton
                        className="btn btn-ghost px-2"
                        title={d.trusted ? "Remove from trusted list" : "Mark as trusted"}
                        action={setTrusted.bind(null, d.id, !d.trusted)}
                      >
                        {d.trusted ? <ShieldOff className="size-4 text-muted" /> : <ShieldCheck className="size-4 text-ok" />}
                      </ActionButton>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
