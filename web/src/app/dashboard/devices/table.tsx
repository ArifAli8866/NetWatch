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

export function DeviceTable({ devices }: { devices: DeviceRow[] }) {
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
      <div className="flex flex-col gap-2.5 border-b border-line px-3.5 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3 sm:px-4">
        <div className="flex max-w-full flex-wrap gap-1">
          {FILTERS.map((f) => (
            <button
              type="button"
              key={f}
              onClick={() => setFilter(f)}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium capitalize transition-colors sm:py-1 ${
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
        <>
          <ul className="divide-y divide-line md:hidden">
            {rows.map((d) => (
              <li key={d.id} className="space-y-2.5 p-3.5">
                <div className="flex items-start gap-3">
                  <DeviceIcon device={d} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <Link href={`/dashboard/devices/${d.id}`} className="truncate text-[14px] font-medium hover:underline">
                        {deviceLabel(d)}
                      </Link>
                      <StatusDot up={d.status === "up"} label />
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
                      <span className="mono text-fg">{d.ip}</span>
                      <span className="mono break-all">{d.mac}</span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1 text-xs text-muted">
                      <span className="truncate">{d.vendor ?? "Unknown vendor"}</span>
                      <DeviceTags d={d} />
                    </div>
                  </div>
                  <TrustToggle d={d} className="btn btn-ghost size-10 shrink-0 px-0" />
                </div>
                <div className="grid grid-cols-3 gap-2 rounded-xl bg-panel-2/60 px-3 py-2 text-xs">
                  <div>
                    <div className="text-[11px] text-subtle">Latency</div>
                    <div className="mt-0.5 font-medium tabular-nums">
                      {d.lastRtt != null ? `${d.lastRtt.toFixed(1)} ms` : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-subtle">Uptime 24h</div>
                    <div className={`mt-0.5 font-medium tabular-nums ${d.uptime != null && d.uptime < 90 ? "text-warn" : ""}`}>
                      {d.uptime != null ? `${d.uptime.toFixed(1)}%` : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-subtle">Ports / Seen</div>
                    <div className="mt-0.5 font-medium tabular-nums">
                      {d.openPorts ? `${d.openPorts} open` : timeAgo(d.lastSeen)}
                    </div>
                  </div>
                </div>
                {d.riskyPorts ? (
                  <div>
                    <Tag tone="bad">{d.riskyPorts} risky port{d.riskyPorts === 1 ? "" : "s"}</Tag>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>

          <div className="hidden overflow-x-auto md:block">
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
                  <th />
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
                            <DeviceTags d={d} />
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
                    <td className="text-right">
                      <TrustToggle d={d} className="btn btn-ghost px-2" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function DeviceTags({ d }: { d: DeviceRow }) {
  return (
    <>
      {d.isGateway ? <Tag tone="accent">Gateway</Tag> : null}
      {d.trusted ? <Tag tone="ok">Trusted</Tag> : <Tag tone="warn">Untrusted</Tag>}
      {d.blocked ? <Tag tone="bad">Blocked</Tag> : null}
    </>
  );
}

function TrustToggle({ d, className }: { d: DeviceRow; className: string }) {
  return (
    <ActionButton
      className={className}
      title={d.trusted ? "Remove from trusted list" : "Mark as trusted"}
      action={setTrusted.bind(null, d.id, !d.trusted)}
    >
      {d.trusted ? <ShieldOff className="size-4 text-muted" /> : <ShieldCheck className="size-4 text-ok" />}
    </ActionButton>
  );
}
