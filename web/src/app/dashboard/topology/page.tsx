import { PageHeader, Empty } from "@/components/ui";
import { TopologyCanvas } from "@/components/topology-canvas";
import { getAgentStatus, getTopologyData } from "@/lib/queries";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Topology" };

export default async function TopologyPage() {
  const [, nodes, agentStatus] = await Promise.all([requireUser(), getTopologyData(), getAgentStatus()]);

  return (
    <>
      <PageHeader
        title="Topology"
        description="Live network radar — click any host to inspect alerts, open ports, and apply quarantine actions"
      />
      {nodes.length === 0 ? (
        <div className="card">
          <Empty title="No devices yet">Start the agent to build the network map.</Empty>
        </div>
      ) : (
        <TopologyCanvas nodes={nodes} agentOnline={agentStatus.online} />
      )}
    </>
  );
}
