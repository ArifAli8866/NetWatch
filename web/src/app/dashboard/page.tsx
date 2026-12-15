import { getAgentKey } from "@/lib/tenant";
import Link from "next/link";
import { headers } from "next/headers";
import { ArrowUpRight, Boxes, Gauge, Globe, ShieldAlert, ShieldCheck, Wifi } from "lucide-react";
import { Stat, SeverityBadge, Empty, RangeTabs, HealthRing, DeviceIcon, KIND_ICON } from "@/components/ui";
import { BandwidthChart, LatencyChart } from "@/components/charts";
import { AgentBanner } from "@/components/agent-setup";
import { Greeting } from "@/components/greeting";
import { SecurityPosturePanel } from "@/components/security-posture";
import {
  getAgentStatus,
  getAlertCounts,
  getAlerts,
  getBandwidthSeries,
  getDevices,
  getLatencySeries,
  getLatestLatency,
  getSecurityAuditData,
  getTopTalkers,
} from "@/lib/queries";
import { requireUser } from "@/lib/session";
import {
  ALERT_LABELS,
  deviceKind,
  formatBits,
  formatBytes,
  healthScore,
  parseRange,
  requestOrigin,
  timeAgo,
  type DeviceKind,
} from "@/lib/net";

export const metadata = { title: "Overview" };

export default async function Overview({ searchParams }: PageProps<"/dashboard">) {
  const range = parseRange((await searchParams).range);
  const [user, devices, counts, alerts, bw, latency, top, gw, inet, agentStatus, audit, h] = await Promise.all([
    requireUser(),
    getDevices(),
    getAlertCounts(),
    getAlerts({ status: "open", limit: 5 }),
    getBandwidthSeries(range),
    getLatencySeries(["gateway", "internet"], range),
    getTopTalkers(range, 5),
    getLatestLatency("gateway"),
    getLatestLatency("internet"),
    getAgentStatus(),
    getSecurityAuditData(),
    headers(),
  ]);
  const origin = requestOrigin(h);
  const showSetup = !agentStatus.online && devices.length === 0;

  const online = devices.filter((d) => d.status === "up").length;
  const untrusted = devices.filter((d) => !d.trusted).length;
  const lastBw = bw.at(-1);
  const maxTop = Math.max(1, ...top.map((t) => t.bytesIn + t.bytesOut));
  const highAlerts = counts.critical + counts.high;

  const score = healthScore({
    online: agentStatus.online,
    gwRtt: gw?.rttAvg,
    inetRtt: inet?.rttAvg,
    inetLoss: inet?.loss,
    highAlerts,
    mediumAlerts: counts.medium,
  });

  // device composition
  const kinds = new Map<DeviceKind, number>();
  for (const d of devices) kinds.set(deviceKind(d), (kinds.get(deviceKind(d)) ?? 0) + 1);
  const composition = [...kinds.entries()].sort((a, b) => b[1] - a[1]);
  const onlinePct = devices.length ? Math.round((online / devices.length) * 100) : 0;

  return (
    <>
      <div className="mb-5 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between sm:gap-4">
        <Greeting name={user.name ?? "there"} />
        <RangeTabs current={range} basePath="/dashboard" />
      </div>

      {showSetup ? (
        <div className="mb-4 sm:mb-5">
          <AgentBanner origin={origin} apiKey={await getAgentKey(Number(user.id))} />
        </div>
      ) : null}

      {/* Hero: health + composition */}
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-5">
        <section className="card flex flex-col items-center gap-4 p-4 sm:flex-row sm:gap-5 sm:p-5 lg:col-span-2">
          <HealthRing score={score} />
          <div className="w-full min-w-0 flex-1">
            <h2 className="text-[17px] font-semibold tracking-tight">Network health</h2>
            <p className="mt-0.5 text-[13px] text-muted">A live score from latency, packet loss and threats.</p>
            <ul className="mt-4 space-y-2.5 text-[13px]">
              <Factor
                icon={Gauge}
                label="Latency"
                value={gw?.rttAvg != null ? `${gw.rttAvg.toFixed(1)} ms` : "—"}
                ok={gw?.rttAvg == null || gw.rttAvg < 30}
              />
              <Factor
                icon={Globe}
                label="Packet loss"
                value={inet ? `${inet.loss.toFixed(0)}%` : "—"}
                ok={!inet || inet.loss < 3}
              />
              <Factor
                icon={highAlerts ? ShieldAlert : ShieldCheck}
                label="Threats"
                value={highAlerts ? `${highAlerts} high` : "None"}
                ok={highAlerts === 0}
              />
            </ul>
          </div>
        </section>

        <section className="card p-4 sm:p-5 lg:col-span-3">
          <div className="flex flex-wrap items-start justify-between gap-2.5 sm:gap-3">
            <div className="min-w-0">
              <h2 className="text-[17px] font-semibold tracking-tight">Your network</h2>
              <p className="mt-0.5 text-[13px] text-muted">
                {devices.length ? `${devices.length} devices discovered · ${onlinePct}% online` : "No devices discovered yet"}
              </p>
            </div>
            <Link href="/dashboard/devices" className="btn py-1 text-xs">
              All devices <ArrowUpRight className="size-3" />
            </Link>
          </div>
          {devices.length ? (
            <>
              <div className="mt-5 h-2 overflow-hidden rounded-full bg-panel-2">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#30d158] to-[#34c7a1] transition-all duration-700"
                  style={{ width: `${onlinePct}%` }}
                />
              </div>
              <div className="mt-1.5 flex justify-between text-[11.5px] text-subtle">
                <span>{online} online</span>
                <span>{devices.length - online} offline</span>
              </div>
              <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {composition.slice(0, 8).map(([k, n]) => {
                  const K = KIND_ICON[k];
                  return (
                    <div key={k} className="flex items-center gap-2.5 rounded-xl bg-panel-2/60 px-3 py-2.5">
                      <span className={`flex size-8 items-center justify-center rounded-[10px] ${K.cls}`}>
                        <K.icon className="size-4" strokeWidth={1.85} />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[15px] leading-none font-semibold tabular-nums">{n}</div>
                        <div className="mt-1 truncate text-[11.5px] text-muted">{K.label}{n === 1 ? "" : "s"}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <Empty title="Waiting for the agent" icon={Wifi}>
              Connect an agent and your devices will be grouped here by type.
            </Empty>
          )}
        </section>
      </div>

      {/* KPI tiles */}
      <div className="mt-3 grid grid-cols-2 gap-3 sm:mt-4 sm:gap-4 lg:grid-cols-4">
        <Stat
          label="Devices online"
          icon={Boxes}
          iconTone="green"
          value={online}
          unit={`/ ${devices.length}`}
          hint={
            devices.length === 0
              ? "No devices yet"
              : untrusted
                ? <span className="text-warn">{untrusted} not trusted</span>
                : "All devices trusted"
          }
        />
        <Stat
          label="Gateway latency"
          icon={Gauge}
          iconTone="blue"
          value={gw?.rttAvg != null ? gw.rttAvg.toFixed(1) : "—"}
          unit="ms"
          tone={gw?.rttAvg != null && gw.rttAvg > 50 ? "warn" : undefined}
          hint={gw?.jitter != null ? `Jitter ${gw.jitter.toFixed(1)} ms` : "No samples yet"}
        />
        <Stat
          label="Internet"
          icon={Globe}
          iconTone="purple"
          value={inet?.rttAvg != null ? inet.rttAvg.toFixed(0) : "—"}
          unit="ms"
          tone={inet && inet.loss > 5 ? "bad" : undefined}
          hint={inet ? `Packet loss ${inet.loss.toFixed(0)}%` : "No samples yet"}
        />
        <Stat
          label="Open alerts"
          icon={ShieldAlert}
          iconTone={highAlerts ? "red" : "orange"}
          value={counts.total}
          tone={highAlerts ? "bad" : counts.total ? "warn" : undefined}
          hint={counts.total ? `${highAlerts} high or critical` : "Nothing needs attention"}
        />
      </div>

      {/* Security posture & baseline drift summary */}
      <div className="mt-3 sm:mt-4">
        <SecurityPosturePanel audit={audit} compact />
      </div>

      {/* Charts */}
      <div className="mt-3 grid gap-3 sm:mt-4 sm:gap-4 lg:grid-cols-3">
        <section className="card lg:col-span-2">
          <div className="card-head">
            <h2 className="card-title">Bandwidth</h2>
            {lastBw ? (
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                <span className="flex items-center gap-1.5 text-muted">
                  <span className="size-2 rounded-full bg-[var(--chart-1)]" />↓{" "}
                  <b className="font-semibold text-fg tabular-nums">{formatBits(lastBw.down)}</b>
                </span>
                <span className="flex items-center gap-1.5 text-muted">
                  <span className="size-2 rounded-full bg-[var(--chart-2)]" />↑{" "}
                  <b className="font-semibold text-fg tabular-nums">{formatBits(lastBw.up)}</b>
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
            <Link href="/dashboard/traffic" className="text-xs text-muted hover:text-fg">
              View all
            </Link>
          </div>
          {top.length ? (
            <ul className="space-y-3.5 px-5 pt-2 pb-5">
              {top.map((t) => (
                <li key={t.id} className="flex items-center gap-3">
                  <DeviceIcon device={{ name: t.name, vendor: t.vendor, hostname: t.hostname }} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2 text-[13px]">
                      <Link href={`/dashboard/devices/${t.id}`} className="truncate font-medium hover:underline">
                        {t.name}
                      </Link>
                      <span className="shrink-0 text-xs text-muted tabular-nums">{formatBytes(t.bytesIn + t.bytesOut)}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-panel-2">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[var(--chart-1)] to-[var(--chart-2)]"
                        style={{ width: `${((t.bytesIn + t.bytesOut) / maxTop) * 100}%` }}
                      />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="No traffic yet">Per-device traffic needs the agent running with sudo.</Empty>
          )}
        </section>
      </div>

      <div className="mt-3 grid gap-3 sm:mt-4 sm:gap-4 lg:grid-cols-3">
        <section className="card lg:col-span-2">
          <div className="card-head">
            <h2 className="card-title">Latency</h2>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
              <span className="flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-[var(--chart-1)]" />
                Gateway
              </span>
              <span className="flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-[var(--chart-3)]" />
                Internet
              </span>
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
            <ul className="px-3 pb-3">
              {alerts.map((a) => (
                <li key={a.id}>
                  <Link
                    href="/dashboard/alerts"
                    className="flex items-center gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-panel-2/60"
                  >
                    <span
                      className={`flex size-8 shrink-0 items-center justify-center rounded-[10px] ${
                        a.severity === "critical" || a.severity === "high" ? "bg-bad-soft text-bad" : "bg-warn-soft text-warn"
                      }`}
                    >
                      <ShieldAlert className="size-4" strokeWidth={1.9} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-medium">{ALERT_LABELS[a.type] ?? a.type}</span>
                        <SeverityBadge severity={a.severity} />
                      </div>
                      <div className="mt-0.5 flex justify-between gap-2 text-xs text-muted">
                        <span className="mono truncate">{a.srcIp ?? a.srcMac ?? "—"}</span>
                        <span className="shrink-0">{timeAgo(a.lastSeen)}</span>
                      </div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="All clear" icon={ShieldCheck}>
              No open alerts. The network looks quiet.
            </Empty>
          )}
        </section>
      </div>
    </>
  );
}

function Factor({
  icon: Icon,
  label,
  value,
  ok,
}: {
  icon: typeof Gauge;
  label: string;
  value: string;
  ok: boolean;
}) {
  return (
    <li className="flex items-center gap-2.5">
      <span className={`flex size-6 items-center justify-center rounded-lg ${ok ? "bg-ok-soft text-ok" : "bg-warn-soft text-warn"}`}>
        <Icon className="size-3.5" strokeWidth={2} />
      </span>
      <span className="text-muted">{label}</span>
      <span className="ml-auto font-medium tabular-nums">{value}</span>
    </li>
  );
}
