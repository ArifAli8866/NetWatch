"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
} from "recharts";
import { formatBits, formatBitsShort } from "@/lib/net";

const fmtTime = (t: number, span: number) => {
  const d = new Date(t);
  if (span > 2 * 86400_000) return d.toLocaleDateString([], { month: "short", day: "numeric" });
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
};

function TooltipBox({
  active,
  payload,
  label,
  format,
}: {
  active?: boolean;
  payload?: { name: string; value: number; color: string }[];
  label?: number;
  format: (v: number) => string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="glass rounded-xl border border-line px-3 py-2 text-xs" style={{ boxShadow: "var(--shadow-lg)" }}>
      <div className="mb-1 text-subtle">{label ? new Date(label).toLocaleString([], { hour: "2-digit", minute: "2-digit", month: "short", day: "numeric" }) : ""}</div>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center gap-2">
          <span className="size-2 rounded-full" style={{ background: p.color }} />
          <span className="text-muted">{p.name}</span>
          <span className="ml-auto pl-3 font-medium tabular-nums">{p.value == null ? "—" : format(p.value)}</span>
        </div>
      ))}
    </div>
  );
}

function span(data: { t: number }[]) {
  return data.length > 1 ? data[data.length - 1].t - data[0].t : 0;
}

function NoData({ height }: { height: number }) {
  return (
    <div style={{ height }} className="flex flex-col items-center justify-center gap-1 text-[13px] text-subtle">
      <span className="text-[14px] font-medium text-muted">No data yet</span>
      Waiting for the agent to report
    </div>
  );
}

export type Series = { key: string; name: string; color: string };

export function LatencyChart({
  data,
  series,
  height = 220,
  unit = "ms",
}: {
  data: Record<string, number | null>[];
  series: Series[];
  height?: number;
  unit?: string;
}) {
  if (!data.length) return <NoData height={height} />;
  const s = span(data as { t: number }[]);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="t" type="number" domain={["dataMin", "dataMax"]} scale="time" tickFormatter={(t) => fmtTime(t, s)} tickLine={false} axisLine={false} minTickGap={40} />
        <YAxis tickLine={false} axisLine={false} width={48} tickFormatter={(v) => `${v}${unit === "%" ? "%" : ""}`} />
        <Tooltip content={<TooltipBox format={(v) => `${v} ${unit}`} />} />
        {series.map((se) => (
          <Line key={se.key} type="monotone" dataKey={se.key} name={se.name} stroke={se.color} strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 0 }} connectNulls isAnimationActive={false} />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

export function BandwidthChart({ data, height = 240 }: { data: { t: number; down: number; up: number }[]; height?: number }) {
  if (!data.length) return <NoData height={height} />;
  const s = span(data);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="gDown" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.28} />
            <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
          </linearGradient>
          <linearGradient id="gUp" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-2)" stopOpacity={0.28} />
            <stop offset="100%" stopColor="var(--chart-2)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="t" type="number" domain={["dataMin", "dataMax"]} scale="time" tickFormatter={(t) => fmtTime(t, s)} tickLine={false} axisLine={false} minTickGap={40} />
        <YAxis tickLine={false} axisLine={false} width={48} tickFormatter={(v) => formatBitsShort(v)} />
        <Tooltip content={<TooltipBox format={formatBits} />} />
        <Area type="monotone" dataKey="down" name="Download" stroke="var(--chart-1)" fill="url(#gDown)" strokeWidth={2} activeDot={{ r: 4, strokeWidth: 0 }} isAnimationActive={false} />
        <Area type="monotone" dataKey="up" name="Upload" stroke="var(--chart-2)" fill="url(#gUp)" strokeWidth={2} activeDot={{ r: 4, strokeWidth: 0 }} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

const PROTO_COLORS: Record<string, string> = {
  TCP: "var(--chart-1)",
  UDP: "var(--chart-2)",
  ICMP: "var(--chart-3)",
  DNS: "var(--chart-4)",
  HTTP: "#ff375f",
  ARP: "#8e8e93",
  Other: "#c7c7cc",
};

export function ProtocolDonut({ data }: { data: { name: string; value: number }[] }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  if (!total) return <NoData height={200} />;
  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:gap-6">
      <div className="relative size-[170px] shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius={60} outerRadius={80} paddingAngle={2} cornerRadius={4} stroke="none" isAnimationActive={false}>
              {data.map((d) => (
                <Cell key={d.name} fill={PROTO_COLORS[d.name] ?? "#a1a1aa"} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <div className="text-lg font-semibold tabular-nums">{total.toLocaleString()}</div>
          <div className="text-[11px] text-subtle">packets</div>
        </div>
      </div>
      <ul className="w-full flex-1 space-y-1.5 text-[13px]">
        {data.map((d) => (
          <li key={d.name} className="flex items-center gap-2">
            <span className="size-2 rounded-full" style={{ background: PROTO_COLORS[d.name] }} />
            <span className="text-muted">{d.name}</span>
            <span className="ml-auto tabular-nums">{((d.value / total) * 100).toFixed(1)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LossBars({ data, height = 140 }: { data: { t: number; loss: number }[]; height?: number }) {
  if (!data.length) return <NoData height={height} />;
  const s = span(data);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="t" type="number" domain={["dataMin", "dataMax"]} scale="time" tickFormatter={(t) => fmtTime(t, s)} tickLine={false} axisLine={false} minTickGap={40} />
        <YAxis tickLine={false} axisLine={false} width={48} domain={[0, (max: number) => Math.max(5, Math.ceil(max))]} tickFormatter={(v) => `${v}%`} />
        <Tooltip content={<TooltipBox format={(v) => `${v}%`} />} cursor={{ fill: "var(--panel-2)" }} />
        <Bar dataKey="loss" name="Packet loss" fill="var(--bad)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Stacked hourly download/upload bars for one device (bits per second). */
export function DeviceTrafficChart({ data, height = 240 }: { data: { t: number; down: number; up: number }[]; height?: number }) {
  if (!data.length) return <NoData height={height} />;
  const s = span(data);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="t" tickFormatter={(t) => fmtTime(t, s)} tickLine={false} axisLine={false} minTickGap={40} />
        <YAxis tickLine={false} axisLine={false} width={48} tickFormatter={(v) => formatBitsShort(v)} />
        <Tooltip content={<TooltipBox format={formatBits} />} cursor={{ fill: "var(--panel-2)" }} />
        <Bar dataKey="down" name="Download" stackId="traffic" fill="var(--chart-1)" isAnimationActive={false} />
        <Bar dataKey="up" name="Upload" stackId="traffic" fill="var(--chart-2)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
