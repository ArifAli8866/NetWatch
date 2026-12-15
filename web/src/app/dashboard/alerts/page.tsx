import Link from "next/link";
import { Search, X } from "lucide-react";
import { PageHeader, SeverityBadge, Empty, Tag } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { getAlertCounts, getAlerts } from "@/lib/queries";
import { requireUser } from "@/lib/session";
import { ALERT_LABELS, timeAgo } from "@/lib/net";
import { blockAlertSource, setAlertStatus } from "@/app/actions";

export const metadata = { title: "Alerts" };

const STATUSES = ["open", "acknowledged", "resolved", "all"];
const SEVERITIES = ["all", "critical", "high", "medium", "low"] as const;
const RULES: [string, string][] = [
  ["arp_spoof", "The MAC of a known IP (especially the gateway) changes, or one MAC claims several IPs"],
  ["port_scan", "One source contacts many different ports on a device within a short time"],
  ["syn_flood", "TCP SYN rate to one device crosses a threshold without completed handshakes"],
  ["icmp_flood", "ICMP echo-request rate to one device crosses a threshold"],
  ["unknown_device", "A MAC address that is not on the trusted list joins the network"],
  ["rogue_dhcp", "DHCP offers/acks arrive from a server other than the real gateway"],
];

export default async function AlertsPage({ searchParams }: PageProps<"/dashboard/alerts">) {
  const sp = await searchParams;
  const status = typeof sp.status === "string" && STATUSES.includes(sp.status) ? sp.status : "open";
  const type = typeof sp.type === "string" && sp.type in ALERT_LABELS ? sp.type : "all";
  const severity = typeof sp.severity === "string" && SEVERITIES.includes(sp.severity as (typeof SEVERITIES)[number]) ? sp.severity : "all";
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";

  const [, alerts, counts] = await Promise.all([
    requireUser(),
    getAlerts({ status, type, severity, q }),
    getAlertCounts(),
  ]);

  const href = (s: string, t: string, sev: string = severity, query: string = q) => {
    const params = new URLSearchParams({ status: s });
    if (t !== "all") params.set("type", t);
    if (sev !== "all") params.set("severity", sev);
    if (query) params.set("q", query);
    return `/dashboard/alerts?${params.toString()}`;
  };
  const openIds = alerts.filter((a) => a.status !== "resolved").map((a) => a.id);

  return (
    <>
      <PageHeader title="Alerts" description="Attacks and anomalies detected by the agent's packet-capture rules">
        <a className="btn" href="/api/export/alerts">Export CSV</a>
        {openIds.length ? (
          <ActionButton action={setAlertStatus.bind(null, openIds, "resolved")} confirm={`Resolve ${openIds.length} alert(s)?`}>
            Resolve all shown
          </ActionButton>
        ) : null}
      </PageHeader>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-muted">Open by severity:</span>
        {(["critical", "high", "medium", "low"] as const).map((sev) => (
          <Link
            key={sev}
            href={href("open", type, sev, q)}
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel px-2.5 py-1 text-xs transition-colors hover:bg-panel-2"
          >
            <SeverityBadge severity={sev} />
            <span className="font-semibold tabular-nums">{counts[sev]}</span>
          </Link>
        ))}
        <span className="ml-1 text-xs text-subtle tabular-nums">{counts.total} open total</span>
      </div>

      <div className="mb-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="inline-flex max-w-full overflow-x-auto rounded-lg border border-line bg-panel p-0.5" role="navigation" aria-label="Filter alerts by status">
            {STATUSES.map((s) => (
              <Link key={s} href={href(s, type)} aria-current={s === status ? "page" : undefined} className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap capitalize sm:py-1 ${s === status ? "bg-panel-2 text-fg" : "text-muted hover:text-fg"}`}>
                {s}
              </Link>
            ))}
          </div>

          <div className="inline-flex max-w-full overflow-x-auto rounded-lg border border-line bg-panel p-0.5" role="navigation" aria-label="Filter alerts by severity">
            {SEVERITIES.map((sev) => (
              <Link key={sev} href={href(status, type, sev)} aria-current={sev === severity ? "page" : undefined} className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap capitalize sm:py-1 ${sev === severity ? "bg-panel-2 text-fg" : "text-muted hover:text-fg"}`}>
                {sev}
              </Link>
            ))}
          </div>

          <form method="GET" action="/dashboard/alerts" className="flex w-full items-center gap-1.5 sm:w-auto">
            <input type="hidden" name="status" value={status} />
            {type !== "all" ? <input type="hidden" name="type" value={type} /> : null}
            {severity !== "all" ? <input type="hidden" name="severity" value={severity} /> : null}
            <div className="relative flex-1 sm:w-60">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-subtle" />
              <input name="q" defaultValue={q} placeholder="Search message, IP, MAC…" aria-label="Search alerts" className="input py-1.5 pl-8 text-[13px]" />
            </div>
            <button type="submit" className="btn py-1.5 text-xs">Search</button>
            {q ? (
              <Link href={href(status, type, severity, "")} className="btn btn-ghost px-2 py-1.5 text-xs" aria-label="Clear search">
                <X className="size-3.5" />
              </Link>
            ) : null}
          </form>
        </div>

        <div className="flex flex-wrap gap-1" role="navigation" aria-label="Filter alerts by type">
          {["all", ...Object.keys(ALERT_LABELS)].map((t) => (
            <Link key={t} href={href(status, t)} aria-current={t === type ? "page" : undefined} className={`rounded-md px-2 py-1.5 text-xs sm:py-1 ${t === type ? "bg-panel-2 font-medium text-fg" : "text-muted hover:text-fg"}`}>
              {t === "all" ? "All types" : ALERT_LABELS[t]}
            </Link>
          ))}
        </div>
      </div>

      <div className="card overflow-hidden">
        {alerts.length ? (
          <>
            <ul className="divide-y divide-line md:hidden">
              {alerts.map((a) => (
                <li key={a.id} className="space-y-2 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <SeverityBadge severity={a.severity} />
                      <AlertStatusTag status={a.status} />
                      {a.emailed ? <span className="text-[11px] text-subtle">emailed</span> : null}
                    </div>
                    <span className="text-xs text-subtle">{timeAgo(a.lastSeen)}</span>
                  </div>
                  <div>
                    <div className="text-[14px] font-medium">
                      {ALERT_LABELS[a.type] ?? a.type}
                      {a.count > 1 ? <span className="ml-1.5 text-xs font-normal text-muted">×{a.count}</span> : null}
                    </div>
                    <p className="mt-0.5 text-xs text-muted">{a.message}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-panel-2/60 px-3 py-2 text-xs">
                    <span>
                      <span className="text-subtle">Attacker: </span>
                      <span className="mono">{a.srcIp ?? "—"}</span>
                      {a.srcMac ? <span className="mono ml-1 break-all text-muted">({a.srcMac})</span> : null}
                    </span>
                    <span>
                      <span className="text-subtle">Target: </span>
                      <span className="mono">{a.target ?? "—"}</span>
                    </span>
                  </div>
                  {a.status !== "resolved" ? (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      <AlertActions id={a.id} status={a.status} srcIp={a.srcIp} btnClass="btn px-3 py-1.5 text-xs" dangerClass="btn btn-danger px-3 py-1.5 text-xs" />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>

            <div className="hidden overflow-x-auto md:block">
              <table className="table">
                <thead>
                  <tr>
                    <th>Severity</th>
                    <th>Detection</th>
                    <th>Attacker</th>
                    <th>Target</th>
                    <th>When</th>
                    <th>Status</th>
                    <th />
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
                        <AlertStatusTag status={a.status} />
                        {a.emailed ? <div className="mt-1 text-[11px] text-subtle">emailed</div> : null}
                      </td>
                      <td>
                        <div className="flex justify-end gap-1">
                          <AlertActions id={a.id} status={a.status} srcIp={a.srcIp} btnClass="btn btn-ghost px-2 text-xs" dangerClass="btn btn-danger px-2 text-xs" />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <Empty title={status === "open" && type === "all" && severity === "all" && !q ? "No open alerts" : "No matching alerts"}>
            {type !== "all" || severity !== "all" || q
              ? "Try adjusting or clearing the active filters."
              : "Detections will appear here as soon as the agent reports them."}
          </Empty>
        )}
      </div>

      <section className="card mt-4 sm:mt-6">
        <div className="card-head"><h2 className="card-title">Detection rules</h2></div>
        <dl className="grid gap-x-8 gap-y-3 px-4 pt-1 pb-5 sm:grid-cols-2 sm:px-5">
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

function AlertStatusTag({ status }: { status: string }) {
  return <Tag tone={status === "open" ? "bad" : status === "acknowledged" ? "warn" : "neutral"}>{status}</Tag>;
}

function AlertActions({
  id,
  status,
  srcIp,
  btnClass,
  dangerClass,
}: {
  id: number;
  status: string;
  srcIp: string | null;
  btnClass: string;
  dangerClass: string;
}) {
  return (
    <>
      {status === "open" ? (
        <ActionButton className={btnClass} action={setAlertStatus.bind(null, [id], "acknowledged")}>Ack</ActionButton>
      ) : null}
      {status !== "resolved" ? (
        <ActionButton className={btnClass} action={setAlertStatus.bind(null, [id], "resolved")}>Resolve</ActionButton>
      ) : null}
      {srcIp && status !== "resolved" ? (
        <ActionButton
          className={dangerClass}
          action={blockAlertSource.bind(null, id)}
          confirm={`Block ${srcIp}? The agent will drop its traffic with a firewall rule.`}
        >
          Block
        </ActionButton>
      ) : null}
    </>
  );
}
