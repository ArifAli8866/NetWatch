import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { Stat, StatusDot, Tag, Empty, UptimeStrip, SeverityBadge, DeviceIcon } from "@/components/ui";
import { LatencyChart, DeviceTrafficChart } from "@/components/charts";
import { ActionButton } from "@/components/action-button";
import { getDevice, getDeviceTraffic } from "@/lib/queries";
import { requireUser } from "@/lib/session";
import { ALERT_LABELS, RISKY_PORTS, formatBytes, timeAgo, deviceLabel } from "@/lib/net";
import { blockIp, deleteDevice, scanDevice, setTrusted, unblockIp } from "@/app/actions";
import { EditDeviceForm } from "./edit-form";

export default async function DevicePage({ params }: PageProps<"/dashboard/devices/[id]">) {
  const { id } = await params;
  const deviceId = Number(id);
  if (!Number.isInteger(deviceId) || deviceId <= 0 || deviceId > 2_147_483_647) notFound();
  const [, data, trafficSeries] = await Promise.all([requireUser(), getDevice(deviceId), getDeviceTraffic(deviceId, 24)]);
  if (!data) notFound();
  const { device: d, ports, latency, hourly, traffic24h, alerts, uptime, now } = data;
  const last = latency.at(-1);
  const title = deviceLabel(d);

  return (
    <>
      <Link href="/dashboard/devices" className="mb-4 inline-flex items-center gap-1 text-[13px] text-muted hover:text-fg">
        <ChevronLeft className="size-4" /> Devices
      </Link>

      <div className="mb-5 flex flex-col gap-4 sm:mb-7 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3 sm:gap-4">
          <DeviceIcon device={d} size="lg" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.022em] break-words sm:text-[28px]">{title}</h1>
              <StatusDot up={d.status === "up"} label />
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted">
              <span className="mono text-fg">{d.ip}</span>
              <span className="mono break-all">{d.mac}</span>
              <span>{d.vendor ?? "Unknown vendor"}</span>
              {d.hostname ? <span className="break-all">{d.hostname}</span> : null}
            </div>
            <div className="mt-2.5 flex flex-wrap gap-1">
              {d.isGateway ? <Tag tone="accent">Gateway</Tag> : null}
              {d.trusted ? <Tag tone="ok">Trusted</Tag> : <Tag tone="warn">Untrusted</Tag>}
              {d.blocked ? <Tag tone="bad">Blocked</Tag> : null}
              {d.tags?.split(",").map((t, idx) => <Tag key={`${t}-${idx}`}>{t}</Tag>)}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <ActionButton action={setTrusted.bind(null, d.id, !d.trusted)}>{d.trusted ? "Untrust" : "Trust"}</ActionButton>
          <ActionButton action={scanDevice.bind(null, d.ip)}>Scan ports</ActionButton>
          {d.blocked ? (
            <ActionButton action={unblockIp.bind(null, d.ip, d.mac)}>Unblock</ActionButton>
          ) : (
            <ActionButton
              className="btn btn-danger"
              action={blockIp.bind(null, d.ip, d.mac)}
              confirm={`Block all traffic from ${d.ip}? The agent will add a firewall rule.`}
            >
              Block
            </ActionButton>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat label="Avg latency" value={last?.avg != null ? last.avg.toFixed(1) : "—"} unit="ms" hint={last?.min != null ? `min ${last.min.toFixed(1)} · max ${last.max?.toFixed(1)} ms` : undefined} />
        <Stat label="Jitter" value={last?.jitter != null ? last.jitter.toFixed(1) : "—"} unit="ms" />
        <Stat label="Packet loss" value={last ? last.loss.toFixed(0) : "—"} unit="%" tone={last && last.loss > 5 ? "bad" : undefined} />
        <Stat
          label="Traffic 24h"
          value={formatBytes((traffic24h?.bytesIn ?? 0) + (traffic24h?.bytesOut ?? 0))}
          hint={`↓ ${formatBytes(traffic24h?.bytesIn ?? 0)} · ↑ ${formatBytes(traffic24h?.bytesOut ?? 0)}`}
        />
      </div>

      <section className="card mt-3 px-4 py-3.5 sm:mt-4 sm:px-5 sm:py-4">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="card-title">Uptime · last 24 hours</h2>
          <span className="text-sm font-medium tabular-nums">{uptime != null ? `${uptime}%` : "—"}</span>
        </div>
        <UptimeStrip hours={hourly} now={now} />
        <div className="mt-2 flex flex-wrap justify-between gap-x-3 gap-y-1 text-[11px] text-subtle">
          <span>24h ago</span>
          <span>First seen {timeAgo(d.firstSeen)} · last seen {timeAgo(d.lastSeen)}</span>
          <span>now</span>
        </div>
      </section>

      <section className="card mt-3 sm:mt-4">
        <div className="card-head">
          <h2 className="card-title">Traffic (24 h)</h2>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-[var(--chart-1)]" />Download</span>
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-[var(--chart-2)]" />Upload</span>
          </div>
        </div>
        {trafficSeries.length ? (
          <div className="px-3 pb-3">
            <DeviceTrafficChart data={trafficSeries} />
          </div>
        ) : (
          <Empty title="No traffic captured yet" />
        )}
      </section>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <section className="card lg:col-span-2">
          <div className="card-head">
            <h2 className="card-title">Round-trip time · 6 hours</h2>
          </div>
          <div className="px-3 pb-3">
            <LatencyChart
              data={latency.map((l) => ({ t: l.t, avg: l.avg, max: l.max }))}
              series={[
                { key: "avg", name: "Average", color: "var(--chart-1)" },
                { key: "max", name: "Max", color: "var(--chart-3)" },
              ]}
            />
          </div>
        </section>
        <section className="card">
          <div className="card-head"><h2 className="card-title">Name and tags</h2></div>
          <div className="px-5 pb-5">
            <EditDeviceForm id={d.id} name={d.name ?? ""} tags={d.tags ?? ""} />
            <div className="mt-5 border-t border-line pt-4">
              <ActionButton
                className="btn btn-ghost px-0 text-bad"
                action={deleteDevice.bind(null, d.id)}
                confirm="Delete this device and all of its history?"
              >
                Delete device
              </ActionButton>
            </div>
          </div>
        </section>
      </div>

      <div className="mt-3 grid gap-3 sm:mt-4 sm:gap-4 lg:grid-cols-2">
        <section className="card overflow-hidden">
          <div className="card-head">
            <h2 className="card-title">Open ports</h2>
            {ports[0] ? <span className="text-xs text-subtle">Scanned {timeAgo(ports[0].scannedAt)}</span> : null}
          </div>
          {ports.length ? (
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr><th>Port</th><th>Service</th><th>Risk</th></tr>
                </thead>
                <tbody>
                  {ports.map((p) => (
                    <tr key={p.id}>
                      <td className="mono whitespace-nowrap">{p.port}/{p.protocol}</td>
                      <td>{p.service ?? "unknown"}</td>
                      <td>
                        {p.risky ? (
                          <span className="flex flex-col gap-0.5">
                            <Tag tone="bad">Risky</Tag>
                            <span className="text-xs text-muted">{RISKY_PORTS[p.port]}</span>
                          </span>
                        ) : (
                          <span className="text-subtle">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="No open ports recorded">Run a port scan to check this device.</Empty>
          )}
        </section>

        <section className="card overflow-hidden">
          <div className="card-head"><h2 className="card-title">Related alerts</h2></div>
          {alerts.length ? (
            <ul className="divide-y divide-line px-5 pb-2">
              {alerts.map((a) => (
                <li key={a.id} className="py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium">{ALERT_LABELS[a.type] ?? a.type}</span>
                    <SeverityBadge severity={a.severity} />
                  </div>
                  <p className="mt-1 text-xs text-muted">{a.message}</p>
                  <div className="mt-1 text-[11px] text-subtle">{timeAgo(a.lastSeen)} · {a.status}</div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="No alerts for this device" />
          )}
        </section>
      </div>
    </>
  );
}
