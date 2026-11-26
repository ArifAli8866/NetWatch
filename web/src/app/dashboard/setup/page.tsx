import { headers } from "next/headers";
import { PageHeader, Tag } from "@/components/ui";
import { AgentSetup } from "@/components/agent-setup";
import { getAgentStatus } from "@/lib/queries";
import { requireUser } from "@/lib/session";
import { timeAgo } from "@/lib/net";

export const metadata = { title: "Connect agent" };

export default async function SetupPage() {
  await requireUser();
  const [{ agent, online }, h] = await Promise.all([getAgentStatus(), headers()]);
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const key = process.env.AGENT_API_KEY ?? "";

  return (
    <>
      <PageHeader title="Connect your agent" description="NetWatch watches a network from a small agent that runs inside it. Set it up in under a minute." />
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card p-6 lg:col-span-2">
          {key ? <AgentSetup origin={origin} apiKey={key} /> : <p className="text-sm text-bad">AGENT_API_KEY is not set on the server.</p>}
        </section>
        <aside className="space-y-4">
          <section className="card p-5">
            <div className="flex items-center justify-between">
              <h2 className="card-title">Agent status</h2>
              <Tag tone={online ? "ok" : "neutral"}>{online ? "Connected" : "Waiting"}</Tag>
            </div>
            {agent ? (
              <dl className="mt-3 space-y-2 text-[13px]">
                {[
                  ["Host", agent.hostname],
                  ["Interface", agent.iface],
                  ["Subnet", agent.subnet],
                  ["Mode", agent.mode],
                  ["Last seen", timeAgo(agent.lastSeen)],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3">
                    <dt className="text-muted">{k}</dt>
                    <dd className="mono truncate">{v ?? "—"}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="mt-3 text-[13px] text-muted">Run the command and the agent will check in here automatically.</p>
            )}
          </section>
          <section className="card p-5 text-[13px] text-muted">
            <h2 className="card-title mb-2">What it does</h2>
            <ul className="list-inside list-disc space-y-1">
              <li>Discovers every device on the network</li>
              <li>Measures latency, jitter and packet loss</li>
              <li>Scans for risky open ports</li>
              <li>Detects attacks and lets you block them</li>
            </ul>
            <p className="mt-3 text-xs">Run it only on a network you own or have permission to monitor.</p>
          </section>
        </aside>
      </div>
    </>
  );
}
