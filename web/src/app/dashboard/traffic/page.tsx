import Link from "next/link";
import { PageHeader, RangeTabs, Empty, Stat } from "@/components/ui";
import { BandwidthChart, LatencyChart, LossBars, ProtocolDonut } from "@/components/charts";
import { getBandwidthSeries, getBandwidthTotals, getLatencySeries, getProtocolTotals, getTopTalkers } from "@/lib/queries";
import { RANGES, formatBits, formatBytes, parseRange } from "@/lib/net";

export const metadata = { title: "Traffic" };

export default async function TrafficPage({ searchParams }: PageProps<"/dashboard/traffic">) {
  const range = parseRange((await searchParams).range);
  const [bw, totalBytes, top, proto, lat] = await Promise.all([
    getBandwidthSeries(range),
    getBandwidthTotals(range),
    getTopTalkers(range, 15),
    getProtocolTotals(range),
    getLatencySeries(["gateway", "internet"], range),
  ]);

  const peakDown = Math.max(0, ...bw.map((b) => b.down));
  const avgDown = bw.length ? bw.reduce((s, b) => s + b.down, 0) / bw.length : 0;
  const avgUp = bw.length ? bw.reduce((s, b) => s + b.up, 0) / bw.length : 0;
  const protoData = [
    { name: "TCP", value: proto.tcp },
    { name: "UDP", value: proto.udp },
    { name: "ICMP", value: proto.icmp },
    { name: "DNS", value: proto.dns },
    { name: "HTTP", value: proto.http },
    { name: "ARP", value: proto.arp },
    { name: "Other", value: proto.other },
  ].filter((p) => p.value > 0);
  const maxTop = Math.max(1, ...top.map((t) => t.bytesIn + t.bytesOut));

  return (
    <>
      <PageHeader title="Traffic" description={`Bandwidth, latency and protocol mix over the last ${RANGES[range].label}`}>
        <RangeTabs current={range} basePath="/dashboard/traffic" />
      </PageHeader>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat label="Avg download" value={formatBits(avgDown)} />
        <Stat label="Avg upload" value={formatBits(avgUp)} />
        <Stat label="Peak download" value={formatBits(peakDown)} />
        <Stat label="Total transferred" value={formatBytes(totalBytes)} />
      </div>

      <section className="card mt-3 sm:mt-4">
        <div className="card-head">
          <h2 className="card-title">Interface throughput</h2>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-[var(--chart-1)]" />Download</span>
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-[var(--chart-2)]" />Upload</span>
          </div>
        </div>
        <div className="px-3 pb-3"><BandwidthChart data={bw} height={280} /></div>
      </section>

      <div className="mt-3 grid gap-3 sm:mt-4 sm:gap-4 lg:grid-cols-3">
        <section className="card overflow-hidden lg:col-span-2">
          <div className="card-head"><h2 className="card-title">Devices using the most data</h2></div>
          {top.length ? (
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr><th>Device</th><th className="text-right">Download</th><th className="text-right">Upload</th><th className="w-[35%]">Share</th></tr>
                </thead>
                <tbody>
                  {top.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <Link href={`/dashboard/devices/${t.id}`} className="font-medium hover:underline">{t.name}</Link>
                        <div className="mono text-muted">{t.ip}</div>
                      </td>
                      <td className="text-right tabular-nums">{formatBytes(t.bytesIn)}</td>
                      <td className="text-right tabular-nums">{formatBytes(t.bytesOut)}</td>
                      <td>
                        <div className="flex h-1.5 overflow-hidden rounded-full bg-panel-2">
                          <div className="bg-[var(--chart-1)]" style={{ width: `${(t.bytesIn / maxTop) * 100}%` }} />
                          <div className="bg-[var(--chart-2)]" style={{ width: `${(t.bytesOut / maxTop) * 100}%` }} />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="No per-device traffic yet">The agent measures per-device traffic with packet capture.</Empty>
          )}
        </section>
        <section className="card">
          <div className="card-head"><h2 className="card-title">Protocol distribution</h2></div>
          <div className="px-4 pt-2 pb-5 sm:px-5"><ProtocolDonut data={protoData} /></div>
        </section>
      </div>

      <div className="mt-3 grid gap-3 sm:mt-4 sm:gap-4 lg:grid-cols-2">
        <section className="card">
          <div className="card-head"><h2 className="card-title">Jitter</h2></div>
          <div className="px-3 pb-3">
            <LatencyChart
              height={180}
              data={lat.map((l) => ({ t: l.t, gateway: l.gateway_jitter ?? null, internet: l.internet_jitter ?? null }))}
              series={[
                { key: "gateway", name: "Gateway", color: "var(--chart-1)" },
                { key: "internet", name: "Internet", color: "var(--chart-3)" },
              ]}
            />
          </div>
        </section>
        <section className="card">
          <div className="card-head"><h2 className="card-title">Packet loss to the internet</h2></div>
          <div className="px-3 pb-3">
            <LossBars height={180} data={lat.map((l) => ({ t: l.t as number, loss: (l.internet_loss as number) ?? 0 }))} />
          </div>
        </section>
      </div>
    </>
  );
}
