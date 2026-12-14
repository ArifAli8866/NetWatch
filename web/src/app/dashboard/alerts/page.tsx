import Link from "next/link";
import { PageHeader, SeverityBadge, Empty, Tag } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { getAlerts } from "@/lib/queries";
import { requireUser } from "@/lib/session";
import { ALERT_LABELS, timeAgo } from "@/lib/net";
import { blockAlertSource, setAlertStatus } from "@/app/actions";

export const metadata = { title: "Alerts" };

const STATUSES = ["open", "acknowledged", "resolved", "all"];
const RULES: [string, string][] = [
  ["arp_spoof", "The MAC of a known IP (especially the gateway) changes, or one MAC claims several IPs"],
  ["port_scan", "One source contacts many different ports on a device within a short time"],
  ["syn_flood", "TCP SYN rate to one device crosses a threshold without completed handshakes"],
  ["icmp_flood", "ICMP echo-request rate to one device crosses a threshold"],
  ["unknown_device", "A MAC address that is not on the trusted list joins the network"],
  ["rogue_dhcp", "DHCP offers arrive from a server other than the real gateway"],
];

export default async function AlertsPage({ searchParams }: PageProps<"/dashboard/alerts">) {
  const sp = await searchParams;
  const status = typeof sp.status === "string" && STATUSES.includes(sp.status) ? sp.status : "open";
  const type = typeof sp.type === "string" && sp.type in ALERT_LABELS ? sp.type : "all";
  const [, alerts] = await Promise.all([requireUser(), getAlerts({ status, type })]);
  const admin = true; // every account fully controls its own workspace
  const href = (s: string, t: string) => `/dashboard/alerts?status=${s}${t !== "all" ? `&type=${t}` : ""}`;
  const openIds = alerts.filter((a) => a.status !== "resolved").map((a) => a.id);

  return (
    <>
      <PageHeader title="Alerts" description="Attacks and anomalies detected by the agent's packet-capture rules">
        {admin ? (
          <>
            <a className="btn" href="/api/export/alerts">Export CSV</a>
            {openIds.length ? (
              <ActionButton action={setAlertStatus.bind(null, openIds, "resolved")} confirm={`Resolve ${openIds.length} alert(s)?`}>
                Resolve all shown
              </ActionButton>
            ) : null}
          </>
        ) : null}
      </PageHeader>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-line bg-panel p-0.5" role="navigation" aria-label="Filter alerts by status">
          {STATUSES.map((s) => (
            <Link key={s} href={href(s, type)} aria-current={s === status ? "page" : undefined} className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize ${s === status ? "bg-panel-2 text-fg" : "text-muted hover:text-fg"}`}>
              {s}
            </Link>
          ))}
        </div>
        <div className="flex flex-wrap gap-1" role="navigation" aria-label="Filter alerts by type">
          {["all", ...Object.keys(ALERT_LABELS)].map((t) => (
            <Link key={t} href={href(status, t)} aria-current={t === type ? "page" : undefined} className={`rounded-md px-2 py-1 text-xs ${t === type ? "bg-panel-2 font-medium text-fg" : "text-muted hover:text-fg"}`}>
              {t === "all" ? "All types" : ALERT_LABELS[t]}
            </Link>
          ))}
        </div>
      </div>

      <div className="card overflow-hidden">
        {alerts.length ? (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Severity</th>
                  <th>Detection</th>
                  <th>Attacker</th>
                  <th>Target</th>
                  <th>When</th>
                  <th>Status</th>
                  {admin ? <th /> : null}
                </tr>
              </thead>
              <tbody>
                {alerts.map((a) => (
                  <tr key={a.id}>
                    <td><SeverityBadge severity={a.severity} /></td>
                    <td className="max-w-[360px]">
                      <div className="font-medium">
                        {ALERT_LABELS[a.type] ?? a.type}
                        {a.count > 1 ? <span className="ml-1.5 text-xs font-normal text-muted">×{a.count}</span> : null}
                      </div>
                      <div className="mt-0.5 text-xs text-muted">{a.message}</div>
                    </td>
                    <td>
                      <div className="mono">{a.srcIp ?? "—"}</div>
                      {a.srcMac ? <div className="mono text-muted">{a.srcMac}</div> : null}
                    </td>
                    <td className="mono">{a.target ?? "—"}</td>
                    <td className="whitespace-nowrap">
                      <div>{timeAgo(a.lastSeen)}</div>
                      <div className="text-xs text-subtle">{a.ts.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</div>
                    </td>
                    <td>
                      <Tag tone={a.status === "open" ? "bad" : a.status === "acknowledged" ? "warn" : "neutral"}>{a.status}</Tag>
                      {a.emailed ? <div className="mt-1 text-[11px] text-subtle">emailed</div> : null}
                    </td>
                    {admin ? (
                      <td>
                        <div className="flex justify-end gap-1">
                          {a.status === "open" ? (
                            <ActionButton className="btn btn-ghost px-2 text-xs" action={setAlertStatus.bind(null, [a.id], "acknowledged")}>Ack</ActionButton>
                          ) : null}
                          {a.status !== "resolved" ? (
                            <ActionButton className="btn btn-ghost px-2 text-xs" action={setAlertStatus.bind(null, [a.id], "resolved")}>Resolve</ActionButton>
                          ) : null}
                          {a.srcIp && a.status !== "resolved" ? (
                            <ActionButton
                              className="btn btn-danger px-2 text-xs"
                              action={blockAlertSource.bind(null, a.id)}
                              confirm={`Block ${a.srcIp}? The agent will drop its traffic with a firewall rule.`}
                            >
                              Block
                            </ActionButton>
                          ) : null}
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title={status === "open" ? "No open alerts" : "No alerts"}>Detections will appear here as soon as the agent reports them.</Empty>
        )}
      </div>

      <section className="card mt-6">
        <div className="card-head"><h2 className="card-title">Detection rules</h2></div>
        <dl className="grid gap-x-8 gap-y-3 px-5 pt-1 pb-5 sm:grid-cols-2">
          {RULES.map(([k, v]) => (
            <div key={k}>
              <dt className="text-[13px] font-medium">{ALERT_LABELS[k]}</dt>
              <dd className="text-xs text-muted">{v}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}
