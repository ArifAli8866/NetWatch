import { Download } from "lucide-react";
import { PageHeader, SeverityBadge } from "@/components/ui";
import { getAlertCounts, getAlerts, getBandwidthSeries, getDevices, getLatestLatency, getTopTalkers } from "@/lib/queries";
import { requireUser } from "@/lib/session";
import { ALERT_LABELS, formatBits, formatBytes, deviceLabel } from "@/lib/net";
import { PrintButton } from "./print-button";

export const metadata = { title: "Reports" };

const EXPORTS = [
  ["devices", "Device inventory"],
  ["alerts", "All alerts"],
  ["ports", "Open ports"],
  ["latency", "Latency samples (7 days)"],
  ["bandwidth", "Bandwidth samples (7 days)"],
];

export default async function ReportsPage() {
  await requireUser();
  const [devices, counts, alerts, bw, top, gw, inet] = await Promise.all([
    getDevices(),
    getAlertCounts(),
    getAlerts({ limit: 15 }),
    getBandwidthSeries("24h"),
    getTopTalkers("24h", 5),
    getLatestLatency("gateway"),
    getLatestLatency("internet"),
  ]);
  const online = devices.filter((d) => d.status === "up").length;
  const risky = devices.filter((d) => d.riskyPorts > 0);
  const avgDown = bw.length ? bw.reduce((s, b) => s + b.down, 0) / bw.length : 0;
  const avgUp = bw.length ? bw.reduce((s, b) => s + b.up, 0) / bw.length : 0;

  return (
    <>
      <div className="print:hidden">
        <PageHeader title="Reports" description="Download data as CSV or print the summary below as PDF">
          <PrintButton />
        </PageHeader>
        <div className="mb-6 flex flex-wrap gap-2">
          {EXPORTS.map(([k, l]) => (
            <a key={k} href={`/api/export/${k}`} className="btn">
              <Download className="size-3.5" /> {l}
            </a>
          ))}
        </div>
      </div>

      <article className="card p-4 sm:p-6 lg:p-8 print:border-0 print:p-0">
        <header className="flex flex-col gap-2 border-b border-line pb-4 sm:flex-row sm:items-start sm:justify-between sm:pb-5">
          <div>
            <h2 className="text-lg font-semibold">NetWatch network report</h2>
            <p className="mt-1 text-[13px] text-muted">Current snapshot and 24-hour traffic summary</p>
          </div>
          <div className="text-xs text-muted sm:text-right">Generated {new Date().toISOString().slice(0, 16).replace("T", " ")} UTC</div>
        </header>

        <div className="grid grid-cols-2 gap-4 py-5 sm:grid-cols-4 sm:gap-6 sm:py-6">
          {[
            ["Devices online", `${online} / ${devices.length}`],
            ["Open alerts", String(counts.total)],
            ["Gateway latency", gw?.rttAvg != null ? `${gw.rttAvg.toFixed(1)} ms` : "—"],
            ["Internet latency", inet?.rttAvg != null ? `${inet.rttAvg.toFixed(0)} ms` : "—"],
            ["Avg download", formatBits(avgDown)],
            ["Avg upload", formatBits(avgUp)],
            ["Untrusted devices", String(devices.filter((d) => !d.trusted).length)],
            ["Devices with risky ports", String(risky.length)],
          ].map(([k, v]) => (
            <div key={k}>
              <div className="text-xs text-muted">{k}</div>
              <div className="mt-1 text-base font-semibold tabular-nums sm:text-lg">{v}</div>
            </div>
          ))}
        </div>

        <h3 className="mt-2 mb-2 text-sm font-semibold">Top devices by traffic</h3>
        <div className="mb-6 overflow-x-auto">
          <table className="table">
            <thead><tr><th>Device</th><th>IP</th><th className="text-right">Total</th></tr></thead>
            <tbody>
              {top.map((t) => (
                <tr key={t.id}><td>{t.name}</td><td className="mono">{t.ip}</td><td className="text-right tabular-nums">{formatBytes(t.bytesIn + t.bytesOut)}</td></tr>
              ))}
              {!top.length ? <tr><td colSpan={3} className="text-muted">No traffic recorded</td></tr> : null}
            </tbody>
          </table>
        </div>

        <h3 className="mb-2 text-sm font-semibold">Devices with risky open ports</h3>
        <div className="mb-6 overflow-x-auto">
          <table className="table">
            <thead><tr><th>Device</th><th>IP</th><th className="text-right">Risky ports</th></tr></thead>
            <tbody>
              {risky.map((d) => (
                <tr key={d.id}><td>{deviceLabel(d)}</td><td className="mono">{d.ip}</td><td className="text-right">{d.riskyPorts}</td></tr>
              ))}
              {!risky.length ? <tr><td colSpan={3} className="text-muted">None found</td></tr> : null}
            </tbody>
          </table>
        </div>

        <h3 className="mb-2 text-sm font-semibold">Recent alerts</h3>
        <div className="overflow-x-auto">
          <table className="table">
            <thead><tr><th>Time</th><th>Detection</th><th>Source</th><th>Severity</th><th>Status</th></tr></thead>
            <tbody>
              {alerts.map((a) => (
                <tr key={a.id}>
                  <td className="whitespace-nowrap">{a.lastSeen.toISOString().slice(0, 16).replace("T", " ")}</td>
                  <td>{ALERT_LABELS[a.type] ?? a.type}</td>
                  <td className="mono">{a.srcIp ?? "—"}</td>
                  <td><SeverityBadge severity={a.severity} /></td>
                  <td className="capitalize">{a.status}</td>
                </tr>
              ))}
              {!alerts.length ? <tr><td colSpan={5} className="text-muted">No alerts</td></tr> : null}
            </tbody>
          </table>
        </div>
      </article>
    </>
  );
}
