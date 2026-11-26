import { Sidebar } from "@/components/sidebar";
import { AutoRefresh } from "@/components/auto-refresh";
import { requireUser } from "@/lib/session";
import { getAgentStatus, getAlertCounts } from "@/lib/queries";
import { timeAgo } from "@/lib/net";

export default async function AppLayout({ children }: LayoutProps<"/dashboard">) {
  const user = await requireUser();
  const [counts, { agent, online }] = await Promise.all([getAlertCounts(), getAgentStatus()]);
  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <Sidebar user={user} openAlerts={counts.total} />
      <div className="min-w-0 flex-1">
        <div className="no-print flex items-center justify-end gap-3 border-b border-line px-4 py-2.5 text-xs text-muted sm:px-8">
          <span className="inline-flex items-center gap-1.5">
            <span className={`size-1.5 rounded-full ${online ? "bg-ok" : "bg-bad"}`} />
            Agent {online ? "online" : "offline"}
          </span>
          {agent ? (
            <span className="hidden truncate sm:inline">
              {[agent.hostname, agent.iface, agent.subnet].filter(Boolean).join(" · ")}
              {agent.mode === "simulate" ? " · simulation" : ""} · seen {timeAgo(agent.lastSeen)}
            </span>
          ) : (
            <span className="hidden sm:inline">no agent has connected yet</span>
          )}
        </div>
        <main className="mx-auto w-full max-w-[1280px] px-4 py-6 sm:px-8 sm:py-8">{children}</main>
      </div>
      <AutoRefresh seconds={5} />
    </div>
  );
}
