import { Sidebar } from "@/components/sidebar";
import { AutoRefresh } from "@/components/auto-refresh";
import { LiveStatus } from "@/components/live-status";
import { CommandPalette, SearchTrigger } from "@/components/command-palette";
import { requireUser } from "@/lib/session";
import { getAgentStatus, getAlertCounts } from "@/lib/queries";

export default async function AppLayout({ children }: LayoutProps<"/dashboard">) {
  const user = await requireUser();
  const [counts, { agent, online, checkedAt }] = await Promise.all([getAlertCounts(), getAgentStatus()]);
  const detail = agent ? [agent.hostname, agent.iface, agent.subnet].filter(Boolean).join(" · ") : null;

  return (
    <div className="flex min-h-[100dvh] flex-col lg:flex-row">
      <Sidebar user={user} openAlerts={counts.total} />
      <div className="min-w-0 flex-1">
        <header className="glass no-print sticky top-14 z-20 flex items-center gap-3 border-b border-line px-3 py-2 sm:px-4 lg:top-0 lg:px-3 lg:py-2.5">
          <LiveStatus online={online} detail={detail} checkedAt={checkedAt} simulated={agent?.mode === "simulate"} />
          <div className="hidden lg:block"><SearchTrigger /></div>
        </header>
        <main className="w-full px-3 py-3.5 sm:px-4 sm:py-4 lg:px-3 lg:py-4">{children}</main>
      </div>
      <AutoRefresh seconds={5} />
      <CommandPalette />
    </div>
  );
}
