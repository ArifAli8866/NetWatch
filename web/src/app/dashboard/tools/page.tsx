import Link from "next/link";
import { PageHeader, Empty, ActionStatus } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { LatencyChart } from "@/components/charts";
import { ToolResultView } from "@/components/tool-result-view";
import { getActions, getAgentStatus } from "@/lib/queries";
import { requireUser } from "@/lib/session";
import { timeAgo } from "@/lib/net";
import { cancelAction } from "@/app/actions";
import { ToolForm } from "./tool-form";

export const metadata = { title: "Tools" };

const LABEL: Record<string, string> = { traceroute: "Traceroute", dns: "DNS lookup", speedtest: "Speed test", scan: "Port scan", ping: "Ping" };

export default async function ToolsPage() {
  const [, runs, speed, agentStatus] = await Promise.all([
    requireUser(),
    getActions(["traceroute", "dns", "speedtest", "scan", "ping"], 25),
    getActions(["speedtest"], 50),
    getAgentStatus(),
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

      {!agentStatus.online ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warn/30 bg-warn-soft/60 px-4 py-2.5 text-xs">
          <span className="text-fg">Your agent is currently offline. Tools queued now stay pending until the agent checks in.</span>
          <Link href="/dashboard/setup" className="font-semibold text-accent underline">Connect agent</Link>
        </div>
      ) : null}

      <div className="grid gap-3 sm:gap-4 lg:grid-cols-3">
        <section className="card p-4 sm:p-5">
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

      <section className="card mt-3 overflow-hidden sm:mt-4">
        <div className="card-head"><h2 className="card-title">Recent runs</h2></div>
        {runs.length ? (
          <ul className="divide-y divide-line">
            {runs.map((r) => (
              <li key={r.id} className="px-4 py-3.5 sm:px-5 sm:py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-medium">{LABEL[r.type] ?? r.type}</span>
                  {r.target ? <span className="mono break-all text-muted">{r.target}</span> : null}
                  <ActionStatus status={r.status} />
                  {r.status === "pending" || r.status === "running" ? (
                    <ActionButton className="btn btn-ghost px-2 text-xs" action={cancelAction.bind(null, r.id)}>Cancel</ActionButton>
                  ) : null}
                  <span className="ml-auto text-xs text-subtle">{timeAgo(r.createdAt)}</span>
                </div>
                {r.result ? <ToolResultView type={r.type} result={r.result} /> : null}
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
