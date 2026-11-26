import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { PageHeader, Stat, SeverityBadge, Empty, RangeTabs } from "@/components/ui";
import { BandwidthChart, LatencyChart } from "@/components/charts";
import {
  getAlertCounts,
  getAlerts,
  getBandwidthSeries,
  getDevices,
  getLatencySeries,
  getLatestLatency,
  getTopTalkers,
} from "@/lib/queries";
import { ALERT_LABELS, formatBits, formatBytes, parseRange, timeAgo } from "@/lib/net";
import { AgentBanner } from "@/components/agent-setup";
import { getAgentStatus } from "@/lib/queries";
import { headers } from "next/headers";

export const metadata = { title: "Overview" };

export default async function Overview({ searchParams }: PageProps<"/dashboard">) {
  const range = parseRange((await searchParams).range);
  const [devices, counts, alerts, bw, latency, top, gw, inet, agentStatus, h] = await Promise.all([
    getDevices(),
    getAlertCounts(),
    getAlerts({ status: "open", limit: 6 }),
    getBandwidthSeries(range),
    getLatencySeries(["gateway", "internet"], range),
    getTopTalkers(range, 6),
    getLatestLatency("gateway"),
    getLatestLatency("internet"),
    getAgentStatus(),
    headers(),
  ]);
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const showSetup = !agentStatus.online && devices.length === 0;

  const online = devices.filter((d) => d.status === "up").length;
  const unknown = devices.filter((d) => !d.trusted).length;
  const lastBw = bw.at(-1);
  const maxTop = Math.max(1, ...top.map((t) => t.bytesIn + t.bytesOut));

  return (
    <>
      <PageHeader title="Overview" description="Live state of the local network">
        <RangeTabs current={range} basePath="/dashboard" />
      </PageHeader>

      {showSetup && process.env.AGENT_API_KEY ? (
        <div className="mb-4">
          <AgentBanner origin={origin} apiKey={process.env.AGENT_API_KEY} />
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat
          label="Devices online"
          value={online}
          unit={`/ ${devices.length}`}
          hint={unknown ? <span className="text-warn">{unknown} not trusted</span> : "All devices trusted"}
        />
        <Stat
          label="Gateway latency"
          value={gw?.rttAvg != null ? gw.rttAvg.toFixed(1) : "—"}
          unit="ms"
          tone={gw?.rttAvg != null && gw.rttAvg > 50 ? "warn" : undefined}
          hint={gw?.jitter != null ? `Jitter ${gw.jitter.toFixed(1)} ms · loss ${gw.loss.toFixed(0)}%` : "No samples yet"}
        />
        <Stat
          label="Internet"
          value={inet?.rttAvg != null ? inet.rttAvg.toFixed(0) : "—"}
          unit="ms"
          tone={inet && inet.loss > 5 ? "bad" : undefined}
          hint={inet ? `Packet loss ${inet.loss.toFixed(0)}%` : "No samples yet"}
        />
        <Stat
          label="Open alerts"
          value={counts.total}
          tone={counts.critical + counts.high > 0 ? "bad" : counts.total ? "warn" : undefined}
          hint={counts.total ? `${counts.critical + counts.high} high or critical` : "Nothing needs attention"}
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <section className="card lg:col-span-2">
          <div className="card-head">
            <h2 className="card-title">Bandwidth</h2>
            {lastBw ? (
              <div className="flex gap-4 text-xs">
                <span className="flex items-center gap-1.5 text-muted">
                  <span className="size-2 rounded-full bg-[var(--chart-1)]" />↓ <b className="font-medium text-fg tabular-nums">{formatBits(lastBw.down)}</b>
                </span>
                <span className="flex items-center gap-1.5 text-muted">
                  <span className="size-2 rounded-full bg-[var(--chart-2)]" />↑ <b className="font-medium text-fg tabular-nums">{formatBits(lastBw.up)}</b>
                </span>
              </div>
            ) : null}
          </div>
          <div className="px-3 pb-3">
            <BandwidthChart data={bw} />
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <h2 className="card-title">Top devices</h2>
            <Link href="/dashboard/traffic" className="text-xs text-muted hover:text-fg">View all</Link>
          </div>
          {top.length ? (
            <ul className="space-y-3 px-5 pt-2 pb-5">
              {top.map((t) => (
                <li key={t.id}>
                  <div className="flex items-baseline justify-between gap-2 text-[13px]">
                    <Link href={`/dashboard/devices/${t.id}`} className="truncate hover:underline">{t.name}</Link>
                    <span className="shrink-0 text-xs text-muted tabular-nums">{formatBytes(t.bytesIn + t.bytesOut)}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-panel-2">
                    <div className="h-full rounded-full bg-[var(--chart-1)]" style={{ width: `${((t.bytesIn + t.bytesOut) / maxTop) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="No traffic yet" />
          )}
        </section>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <section className="card lg:col-span-2">
          <div className="card-head">
            <h2 className="card-title">Latency</h2>
            <div className="flex gap-4 text-xs text-muted">
              <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-[var(--chart-1)]" />Gateway</span>
              <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-[var(--chart-3)]" />Internet</span>
            </div>
          </div>
          <div className="px-3 pb-3">
            <LatencyChart
              data={latency}
              series={[
                { key: "gateway", name: "Gateway", color: "var(--chart-1)" },
                { key: "internet", name: "Internet", color: "var(--chart-3)" },
              ]}
            />
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <h2 className="card-title">Recent alerts</h2>
            <Link href="/dashboard/alerts" className="inline-flex items-center gap-0.5 text-xs text-muted hover:text-fg">
              All alerts <ArrowUpRight className="size-3" />
            </Link>
          </div>
          {alerts.length ? (
            <ul className="divide-y divide-line px-5 pb-2">
              {alerts.map((a) => (
                <li key={a.id} className="py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium">{ALERT_LABELS[a.type] ?? a.type}</span>
                    <SeverityBadge severity={a.severity} />
                  </div>
                  <div className="mt-1 flex justify-between gap-2 text-xs text-muted">
                    <span className="mono truncate">{a.srcIp ?? a.srcMac ?? "—"}{a.target ? ` → ${a.target}` : ""}</span>
                    <span className="shrink-0">{timeAgo(a.lastSeen)}</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="No open alerts">The network looks quiet.</Empty>
          )}
        </section>
      </div>
    </>
  );
}
