import { PageHeader, Empty } from "@/components/ui";
import { getDevices } from "@/lib/queries";
import type { TopoDevice } from "@/lib/topology";
import { TopologyView } from "./topology-view";

export const metadata = { title: "Topology" };

export default async function TopologyPage() {
  const rows = await getDevices();
  // only the fields the map needs, as plain values the client component can receive
  const devices: TopoDevice[] = rows.map((d) => ({
    id: d.id,
    ip: d.ip,
    mac: d.mac,
    vendor: d.vendor,
    hostname: d.hostname,
    name: d.name,
    trusted: d.trusted,
    isGateway: d.isGateway,
    blocked: d.blocked,
    status: d.status,
    lastRtt: d.lastRtt,
    lastLoss: d.lastLoss,
    uptime: d.uptime,
    openPorts: d.openPorts,
    riskyPorts: d.riskyPorts,
  }));

  return (
    <>
      <PageHeader title="Topology" description="The gateway and every device connected to it. Click a device for details.">
        <div className="flex flex-wrap gap-3 text-xs text-muted">
          {[["var(--ok)", "Trusted"], ["var(--warn)", "Untrusted"], ["var(--bad)", "Blocked"], ["var(--subtle)", "Offline"]].map(([c, l]) => (
            <span key={l} className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: c }} />{l}</span>
          ))}
        </div>
      </PageHeader>
      {devices.length === 0 ? (
        <div className="card">
          <Empty title="No devices yet">Start the agent to build the network map.</Empty>
        </div>
      ) : (
        <TopologyView devices={devices} />
      )}
    </>
  );
}
