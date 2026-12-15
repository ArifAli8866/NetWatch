import { PageHeader, Empty } from "@/components/ui";
import { deviceLabel } from "@/lib/net";
import { getDevices } from "@/lib/queries";

export const metadata = { title: "Topology" };

export default async function TopologyPage() {
  const devices = await getDevices();
  const gateway = devices.find((d) => d.isGateway);
  const others = devices.filter((d) => !d.isGateway);

  const W = 900;
  const H = 640;
  const cx = W / 2;
  const cy = H / 2 + 30;
  const rings = Math.max(1, Math.min(4, Math.ceil(others.length / 16)));
  const nodes = others.map((d, i) => {
    const ring = i % rings;
    const perRing = Math.ceil(others.length / rings);
    const idx = Math.floor(i / rings);
    const r = rings === 1 ? 220 : 120 + (ring / Math.max(1, rings - 1)) * 125;
    const a = ((idx + 0.5) / Math.max(1, perRing)) * Math.PI * 2 + (ring * Math.PI) / Math.max(1, perRing) - Math.PI / 2;
    return { d, x: cx + Math.cos(a) * r * 1.35, y: cy + Math.sin(a) * r * 0.95 };
  });

  const color = (d: (typeof devices)[number]) =>
    d.blocked ? "var(--bad)" : d.status !== "up" ? "var(--subtle)" : !d.trusted ? "var(--warn)" : "var(--ok)";

  return (
    <>
      <PageHeader title="Topology" description="The gateway and every device connected to it">
        <div className="flex flex-wrap gap-3 text-xs text-muted">
          {[["var(--ok)", "Trusted"], ["var(--warn)", "Untrusted"], ["var(--bad)", "Blocked"], ["var(--subtle)", "Offline"]].map(([c, l]) => (
            <span key={l} className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: c }} />{l}</span>
          ))}
        </div>
      </PageHeader>
      <div className="card overflow-hidden">
        {devices.length === 0 ? (
          <Empty title="No devices yet">Start the agent to build the network map.</Empty>
        ) : (
          <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Network topology map">
            {/* internet */}
            <line x1={cx} y1={40} x2={cx} y2={cy} stroke="var(--border)" strokeWidth={1.5} strokeDasharray="4 4" />
            {nodes.map(({ d, x, y }) => (
              <line key={`l${d.id}`} x1={cx} y1={cy} x2={x} y2={y} stroke={d.status === "up" ? "var(--border)" : "var(--panel-2)"} strokeWidth={1.25} />
            ))}
            <g>
              <circle cx={cx} cy={40} r={18} fill="var(--panel-2)" stroke="var(--border)" />
              <text x={cx} y={44} textAnchor="middle" fontSize={11} fill="var(--muted)">WAN</text>
              <text x={cx + 26} y={44} fontSize={11} fill="var(--subtle)">Internet</text>
            </g>
            <a href={gateway ? `/dashboard/devices/${gateway.id}` : "#"}>
              <circle cx={cx} cy={cy} r={30} fill="var(--fg)" />
              <text x={cx} y={cy + 4} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--bg)">Router</text>
              <text x={cx} y={cy + 48} textAnchor="middle" fontSize={11} fill="var(--muted)" className="font-mono">{gateway?.ip ?? "gateway"}</text>
            </a>
            {nodes.map(({ d, x, y }) => (
              <a key={d.id} href={`/dashboard/devices/${d.id}`}>
                <title>{`${deviceLabel(d)} — ${d.ip}`}</title>
                <circle cx={x} cy={y} r={14} fill="var(--panel)" stroke={color(d)} strokeWidth={2.5} />
                <circle cx={x} cy={y} r={4} fill={color(d)} />
                <text x={x} y={y + 28} textAnchor="middle" fontSize={11} fill="var(--fg)">
                  {deviceLabel(d).slice(0, 18)}
                </text>
                <text x={x} y={y + 42} textAnchor="middle" fontSize={10} fill="var(--subtle)" className="font-mono">{d.ip}</text>
              </a>
            ))}
          </svg>
        )}
      </div>
    </>
  );
}
