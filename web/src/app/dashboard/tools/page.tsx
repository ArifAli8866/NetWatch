import { PageHeader, Empty, ActionStatus } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { LatencyChart } from "@/components/charts";
import { getActions } from "@/lib/queries";
import { requireUser } from "@/lib/session";
import { timeAgo } from "@/lib/net";
import { cancelAction } from "@/app/actions";
import { ToolForm } from "./tool-form";

export const metadata = { title: "Tools" };

const LABEL: Record<string, string> = { traceroute: "Traceroute", dns: "DNS lookup", speedtest: "Speed test", scan: "Port scan", ping: "Ping" };

export default async function ToolsPage() {
  const [, runs, speed] = await Promise.all([
    requireUser(),
    getActions(["traceroute", "dns", "speedtest", "scan", "ping"], 25),
    getActions(["speedtest"], 50),
  ]);
  const speedHistory = speed
    .filter((s) => s.status === "done" && s.result)
    .map((s) => {
      const r = s.result as { download_mbps?: number; upload_mbps?: number };
      return { t: new Date(s.completedAt ?? s.createdAt).getTime(), down: r.download_mbps ?? null, up: r.upload_mbps ?? null };
    })
    .reverse();

  return (
    <>
      <PageHeader title="Tools" description="Run network diagnostics from the agent inside the LAN" />
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card p-5">
          <h2 className="card-title">Run a tool</h2>
          <ToolForm />
        </section>
        <section className="card lg:col-span-2">
          <div className="card-head"><h2 className="card-title">Internet speed history</h2></div>
          <div className="px-3 pb-3">
            <LatencyChart
              height={200}
              unit="Mbps"
              data={speedHistory}
              series={[
                { key: "down", name: "Download", color: "var(--chart-1)" },
                { key: "up", name: "Upload", color: "var(--chart-2)" },
              ]}
            />
          </div>
        </section>
      </div>

      <section className="card mt-4 overflow-hidden">
        <div className="card-head"><h2 className="card-title">Recent runs</h2></div>
        {runs.length ? (
          <ul className="divide-y divide-line">
            {runs.map((r) => (
              <li key={r.id} className="px-5 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-medium">{LABEL[r.type] ?? r.type}</span>
                  {r.target ? <span className="mono text-muted">{r.target}</span> : null}
                  <ActionStatus status={r.status} />
                  {r.status === "pending" || r.status === "running" ? (
                    <ActionButton className="btn btn-ghost px-2 text-xs" action={cancelAction.bind(null, r.id)}>Cancel</ActionButton>
                  ) : null}
                  <span className="ml-auto text-xs text-subtle">{timeAgo(r.createdAt)}</span>
                </div>
                {r.result ? (
                  <pre className="mt-3 max-h-72 overflow-auto rounded-lg bg-panel-2 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted">
                    {formatResult(r.type, r.result)}
                  </pre>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="No runs yet" />
        )}
      </section>
    </>
  );
}

function formatResult(type: string, r: unknown): string {
  if (typeof r === "string") return r;
  const o = r as Record<string, unknown>;
  if (o.error) return `Error: ${o.error}`;
  if (type === "speedtest") return `Download ${o.download_mbps} Mbps · Upload ${o.upload_mbps} Mbps · Ping ${o.ping_ms} ms${o.server ? ` · ${o.server}` : ""}`;
  if (type === "scan" && Array.isArray(o.ports)) {
    return o.ports.length
      ? (o.ports as { port: number; protocol?: string; service?: string }[])
          .map((p) => `${`${p.port}/${p.protocol ?? "tcp"}`.padEnd(10)} ${p.service ?? ""}`)
          .join("\n")
      : "No open ports found";
  }
  if (typeof o.output === "string") return o.output;
  return JSON.stringify(o, null, 2);
}
