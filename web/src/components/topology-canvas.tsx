"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import {
  Activity,
  ArrowUpRight,
  Lock,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  X,
} from "lucide-react";
import { blockIp, scanDevice, setTrusted, unblockIp } from "@/app/actions";
import { ALERT_LABELS, RISKY_PORTS, formatBytes } from "@/lib/net";
import { BLOCK_DURATIONS } from "@/lib/defence-policy";

export type TopologyNode = {
  id: number;
  ip: string;
  mac: string;
  label: string;
  vendor: string | null;
  hostname: string | null;
  status: string;
  trusted: boolean;
  blocked: boolean;
  isGateway: boolean;
  lastRtt: number | null;
  lastLoss: number | null;
  openPorts: number;
  riskyPorts: number;
  bytes24h: number;
  alert: { severity: string; type: string; message: string } | null;
  ports: { port: number; service: string | null; risky: boolean }[];
};

type Filter = "all" | "online" | "untrusted" | "risky" | "blocked";

export function TopologyCanvas({ nodes, agentOnline }: { nodes: TopologyNode[]; agentOnline: boolean }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedId, setSelectedId] = useState<number | null>(nodes.find((n) => n.alert || n.blocked)?.id ?? nodes[0]?.id ?? null);
  const [blockMins, setBlockMins] = useState<number>(15);
  const [notice, setNotice] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [pending, start] = useTransition();

  const gateway = nodes.find((d) => d.isGateway);
  const others = nodes.filter((d) => !d.isGateway);

  const visibleIds = new Set(
    others
      .filter((d) => {
        if (filter === "online") return d.status === "up";
        if (filter === "untrusted") return !d.trusted;
        if (filter === "risky") return d.riskyPorts > 0 || Boolean(d.alert);
        if (filter === "blocked") return d.blocked;
        return true;
      })
      .map((d) => d.id),
  );

  const selected = nodes.find((n) => n.id === selectedId) ?? null;

  const W = 900;
  const H = 640;
  const cx = W / 2;
  const cy = H / 2 + 30;
  const rings = Math.max(1, Math.min(4, Math.ceil(others.length / 16)));
  const maxBytes = Math.max(1, ...others.map((o) => o.bytes24h));

  const positioned = others.map((d, i) => {
    const ring = i % rings;
    const perRing = Math.ceil(others.length / rings);
    const idx = Math.floor(i / rings);
    const r = rings === 1 ? 220 : 120 + (ring / Math.max(1, rings - 1)) * 125;
    const a = ((idx + 0.5) / Math.max(1, perRing)) * Math.PI * 2 + (ring * Math.PI) / Math.max(1, perRing) - Math.PI / 2;
    return { d, x: cx + Math.cos(a) * r * 1.35, y: cy + Math.sin(a) * r * 0.95 };
  });

  const strokeTone = (d: TopologyNode) =>
    d.blocked
      ? "var(--bad)"
      : d.alert
        ? "var(--bad)"
        : d.status !== "up"
          ? "var(--subtle)"
          : !d.trusted
            ? "var(--warn)"
            : "var(--ok)";

  const runAction = (fn: () => Promise<unknown>, okText: string) => {
    setNotice(null);
    start(async () => {
      try {
        await fn();
        setNotice({ tone: "ok", text: okText });
      } catch (e) {
        setNotice({ tone: "bad", text: e instanceof Error ? e.message : "Action failed" });
      }
    });
  };

  const counts: Record<Filter, number> = {
    all: others.length,
    online: others.filter((d) => d.status === "up").length,
    untrusted: others.filter((d) => !d.trusted).length,
    risky: others.filter((d) => d.riskyPorts > 0 || Boolean(d.alert)).length,
    blocked: others.filter((d) => d.blocked).length,
  };

  return (
    <div className="space-y-4">
      {/* Filter & Legend Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap gap-1 rounded-full bg-panel-2 p-1" role="group" aria-label="Filter topology nodes">
          {(
            [
              ["all", "All"],
              ["online", "Online"],
              ["untrusted", "Untrusted"],
              ["risky", "Alerts / Risky"],
              ["blocked", "Blocked"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              aria-pressed={filter === key}
              className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                filter === key ? "bg-panel text-fg shadow-sm" : "text-muted hover:text-fg"
              }`}
            >
              {label} <span className="ml-0.5 text-[11px] opacity-70 tabular-nums">{counts[key]}</span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-3 text-xs text-muted">
          {[
            ["var(--ok)", "Trusted"],
            ["var(--warn)", "Untrusted"],
            ["var(--bad)", "Alert / Blocked"],
            ["var(--subtle)", "Offline"],
          ].map(([c, l]) => (
            <span key={l} className="flex items-center gap-1.5">
              <span className="size-2 rounded-full" style={{ background: c }} />
              {l}
            </span>
          ))}
        </div>
      </div>

      {/* Map + Node Inspector Grid */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className={`card overflow-hidden ${selected ? "lg:col-span-8" : "lg:col-span-12"}`}>
          <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full select-none" role="img" aria-label="Interactive network topology radar">
            <defs>
              <radialGradient id="nw-topo-gw" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.16" />
                <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* Ambient LAN Radar Rings */}
            <circle cx={cx} cy={cy} r={300} fill="url(#nw-topo-gw)" />
            <circle cx={cx} cy={cy} r={140} fill="none" stroke="var(--border)" strokeDasharray="3 5" strokeOpacity={0.6} />
            <circle cx={cx} cy={cy} r={245} fill="none" stroke="var(--border)" strokeDasharray="3 5" strokeOpacity={0.45} />

            {/* WAN link */}
            <line x1={cx} y1={42} x2={cx} y2={cy} stroke="var(--border)" strokeWidth={1.6} strokeDasharray="4 4" />

            {/* Device links + live bandwidth pulse */}
            {positioned.map(({ d, x, y }) => {
              const show = visibleIds.has(d.id);
              const bwRatio = d.bytes24h / maxBytes;
              const linkStroke = d.blocked ? "var(--bad)" : d.alert ? "var(--warn)" : d.status === "up" ? "var(--border-strong)" : "var(--panel-2)";
              return (
                <g key={`link-${d.id}`} opacity={show ? 1 : 0.14}>
                  <line
                    x1={cx}
                    y1={cy}
                    x2={x}
                    y2={y}
                    stroke={linkStroke}
                    strokeWidth={d.status === "up" ? 1.2 + bwRatio * 2 : 1}
                    strokeDasharray={d.blocked ? "4 4" : undefined}
                  />
                  {show && agentOnline && d.status === "up" && !d.blocked && d.bytes24h > 0 ? (
                    <circle r={2.8} fill="var(--accent)" className="motion-reduce:hidden">
                      <animateMotion
                        dur={`${Math.max(1.8, 4.8 - bwRatio * 2.5).toFixed(1)}s`}
                        repeatCount="indefinite"
                        path={`M${x},${y} L${cx},${cy}`}
                      />
                    </circle>
                  ) : null}
                </g>
              );
            })}

            {/* WAN badge */}
            <g>
              <circle cx={cx} cy={42} r={18} fill="var(--panel-2)" stroke="var(--border)" />
              <text x={cx} y={46} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--muted)">WAN</text>
              <text x={cx + 26} y={46} fontSize={11} fill="var(--subtle)">Internet</text>
            </g>

            {/* Gateway node */}
            <g
              role="button"
              tabIndex={0}
              onClick={() => gateway && setSelectedId(gateway.id)}
              onKeyDown={(e) => {
                if (gateway && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  setSelectedId(gateway.id);
                }
              }}
              className="cursor-pointer outline-none"
            >
              {selectedId === gateway?.id ? (
                <circle cx={cx} cy={cy} r={37} fill="none" stroke="var(--accent)" strokeWidth={2.5} />
              ) : null}
              <circle cx={cx} cy={cy} r={30} fill="var(--fg)" />
              <text x={cx} y={cy + 4} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--bg)">Router</text>
              <text x={cx} y={cy + 49} textAnchor="middle" fontSize={11} fill="var(--muted)" className="font-mono">
                {gateway?.ip ?? "gateway"}
              </text>
            </g>

            {/* Endpoint nodes */}
            {positioned.map(({ d, x, y }) => {
              const show = visibleIds.has(d.id);
              const isSelected = selectedId === d.id;
              const tone = strokeTone(d);
              return (
                <g
                  key={d.id}
                  opacity={show ? 1 : 0.16}
                  role="button"
                  tabIndex={show ? 0 : -1}
                  aria-label={`${d.label} (${d.ip})`}
                  onClick={() => setSelectedId(d.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedId(d.id);
                    }
                  }}
                  className="cursor-pointer outline-none"
                >
                  <title>{`${d.label} — ${d.ip} (${d.blocked ? "Blocked" : d.status})`}</title>
                  {(d.alert || d.blocked) && show ? (
                    <circle cx={x} cy={y} r={21} fill="none" stroke="var(--bad)" strokeWidth={1.5} strokeOpacity={0.55} />
                  ) : null}
                  {isSelected ? (
                    <circle cx={x} cy={y} r={20} fill="none" stroke="var(--accent)" strokeWidth={2.5} />
                  ) : null}
                  <circle cx={x} cy={y} r={14} fill="var(--panel)" stroke={tone} strokeWidth={2.5} />
                  <circle cx={x} cy={y} r={4.2} fill={tone} />
                  <text x={x} y={y + 28} textAnchor="middle" fontSize={11} fontWeight={isSelected ? 600 : 500} fill="var(--fg)">
                    {d.label.slice(0, 18)}
                  </text>
                  <text x={x} y={y + 41} textAnchor="middle" fontSize={10} fill="var(--subtle)" className="font-mono">
                    {d.ip}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Live Node Inspector Panel */}
        {selected ? (
          <aside className="card flex flex-col justify-between p-5 lg:col-span-4">
            <div>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: strokeTone(selected) }} />
                    <h2 className="truncate text-[17px] font-semibold tracking-tight">{selected.label}</h2>
                  </div>
                  <div className="mt-1 font-mono text-xs text-muted">{selected.ip} · {selected.mac}</div>
                  {selected.vendor ? <div className="mt-0.5 text-xs text-subtle">{selected.vendor}</div> : null}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="btn btn-ghost size-8 p-0"
                  aria-label="Close inspector"
                >
                  <X className="size-4" />
                </button>
              </div>

              {/* Status tags */}
              <div className="mt-3 flex flex-wrap gap-1.5">
                {selected.isGateway ? <span className="pill bg-accent-soft text-accent">Gateway</span> : null}
                <span className={`pill ${selected.trusted ? "bg-ok-soft text-ok" : "bg-warn-soft text-warn"}`}>
                  {selected.trusted ? "Trusted" : "Untrusted"}
                </span>
                {selected.blocked ? <span className="pill bg-bad-soft text-bad">Blocked</span> : null}
              </div>

              {/* Alert Banner if active */}
              {selected.alert ? (
                <div className="mt-4 rounded-xl border border-bad/25 bg-bad-soft/60 p-3 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-bad">
                    <ShieldAlert className="size-3.5" />
                    {ALERT_LABELS[selected.alert.type] ?? selected.alert.type} ({selected.alert.severity})
                  </div>
                  <p className="mt-1 text-fg/85">{selected.alert.message}</p>
                </div>
              ) : null}

              {/* Metrics */}
              <dl className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-panel-2/70 p-3 text-xs">
                <div>
                  <dt className="text-muted">Latency</dt>
                  <dd className="mt-0.5 font-mono font-semibold">{selected.lastRtt != null ? `${selected.lastRtt.toFixed(1)} ms` : "—"}</dd>
                </div>
                <div>
                  <dt className="text-muted">24h Traffic</dt>
                  <dd className="mt-0.5 font-mono font-semibold">{formatBytes(selected.bytes24h)}</dd>
                </div>
                <div>
                  <dt className="text-muted">Open Ports</dt>
                  <dd className="mt-0.5 font-mono font-semibold">
                    {selected.openPorts}
                    {selected.riskyPorts ? <span className="ml-1 text-bad">({selected.riskyPorts} risky)</span> : null}
                  </dd>
                </div>
              </dl>

              {/* Exposed ports snippet */}
              {selected.ports.length ? (
                <div className="mt-4">
                  <div className="text-xs font-medium text-muted">Detected services</div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {selected.ports.slice(0, 6).map((p) => (
                      <span
                        key={p.port}
                        title={p.risky ? RISKY_PORTS[p.port] : undefined}
                        className={`pill font-mono ${p.risky ? "bg-bad-soft text-bad" : "bg-panel-2 text-muted"}`}
                      >
                        {p.port} {p.service ?? ""}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            {/* Direct 1-click Topology Controls */}
            <div className="mt-6 space-y-2.5 border-t border-line pt-4">
              {!agentOnline ? (
                <p className="text-[11.5px] text-warn">Agent offline — queued actions execute on next check-in.</p>
              ) : null}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => runAction(() => setTrusted(selected.id, !selected.trusted), selected.trusted ? "Marked untrusted" : "Marked trusted")}
                  className="btn justify-center text-xs"
                >
                  <ShieldCheck className="size-3.5" />
                  {selected.trusted ? "Untrust" : "Trust"}
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => runAction(() => scanDevice(selected.ip), `Port scan queued for ${selected.ip}`)}
                  className="btn justify-center text-xs"
                >
                  <ScanLine className="size-3.5" />
                  Scan ports
                </button>
              </div>

              {!selected.isGateway ? (
                selected.blocked ? (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => runAction(() => unblockIp(selected.ip, selected.mac), `Unblock queued for ${selected.ip}`)}
                    className="btn w-full justify-center text-xs"
                  >
                    <Unlock className="size-3.5" />
                    Unblock {selected.ip}
                  </button>
                ) : (
                  <div className="flex gap-2">
                    <select
                      aria-label="Quarantine duration"
                      value={blockMins}
                      onChange={(e) => setBlockMins(Number(e.target.value))}
                      className="input w-32 py-1.5 text-xs"
                    >
                      {BLOCK_DURATIONS.map((d) => (
                        <option key={d.minutes} value={d.minutes}>{d.label}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() =>
                        runAction(
                          () => blockIp(selected.ip, selected.mac, blockMins),
                          `Block queued for ${selected.ip}${blockMins > 0 ? ` (${blockMins >= 60 ? `${blockMins / 60}h` : `${blockMins}m`})` : ""}`,
                        )
                      }
                      className="btn btn-danger flex-1 justify-center text-xs"
                    >
                      <Lock className="size-3.5" />
                      Block host
                    </button>
                  </div>
                )
              ) : (
                <div className="rounded-lg bg-panel-2 px-3 py-2 text-[11.5px] text-muted">
                  <Activity className="mr-1 inline size-3.5" />
                  Gateway protection is managed in{" "}
                  <Link href="/dashboard/defence" className="text-accent underline">Defence</Link>.
                </div>
              )}

              {notice ? (
                <p className={`text-xs ${notice.tone === "bad" ? "text-bad" : "text-ok"}`} aria-live="polite">
                  {notice.text}
                </p>
              ) : null}

              <Link href={`/dashboard/devices/${selected.id}`} className="btn btn-ghost w-full justify-center text-xs">
                Open device details <ArrowUpRight className="size-3.5" />
              </Link>
            </div>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
