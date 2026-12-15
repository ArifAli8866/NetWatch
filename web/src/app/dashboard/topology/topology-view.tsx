"use client";

/**
 * Interactive network map: layout switcher, search, filter pills, zoom/pan and a node inspector
 * with inline actions. All geometry comes from the pure helpers in src/lib/topology.ts.
 */
import Link from "next/link";
import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { AlertTriangle, ExternalLink, Minus, Plus, RotateCcw, Search, X } from "lucide-react";
import { ActionButton } from "@/components/action-button";
import { DeviceIcon, KIND_ICON, StatusDot, Tag } from "@/components/ui";
import { blockIp, scanDevice, setTrusted, unblockIp } from "@/app/actions";
import { BLOCK_DURATIONS } from "@/lib/defence-policy";
import { deviceKind, deviceLabel } from "@/lib/net";
import {
  FILTERS,
  GATEWAY_R,
  NODE_R,
  buildTopologyLayout,
  filterCounts,
  linkHealth,
  shortLabel,
  visibleDevices,
  type LayoutMode,
  type LinkHealth,
  type TopoDevice,
  type TopoFilter,
} from "@/lib/topology";

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 3;
const ZOOM_STEP = 1.25;

const LINK_STYLE: Record<LinkHealth, { stroke: string; dash?: string; label: string }> = {
  good: { stroke: "var(--ok)", label: "Good (< 20 ms)" },
  fair: { stroke: "var(--warn)", label: "Slow (< 80 ms)" },
  poor: { stroke: "var(--bad)", dash: "5 4", label: "High latency or loss" },
  down: { stroke: "var(--subtle)", dash: "2 5", label: "Offline" },
  unknown: { stroke: "var(--border-strong)", label: "No data" },
};

/** Node ring colour, matching the legend: blocked, offline, untrusted, trusted. */
function ringColor(d: TopoDevice) {
  if (d.blocked) return "var(--bad)";
  if (d.status !== "up") return "var(--subtle)";
  if (!d.trusted) return "var(--warn)";
  return "var(--ok)";
}

/** A thin outline in the card colour behind text, so link lines never run through a label. */
const HALO = { stroke: "var(--panel)", strokeWidth: 3, strokeLinejoin: "round", paintOrder: "stroke" } as const;

const fmtMs = (v: number) => (v < 10 ? v.toFixed(1) : Math.round(v).toString());

export function TopologyView({ devices }: { devices: TopoDevice[] }) {
  const [mode, setMode] = useState<LayoutMode>("radial");
  const [filter, setFilter] = useState<TopoFilter>("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [view, setView] = useState({ k: 1, x: 0, y: 0 }); // zoom and pan, in SVG units
  const svgRef = useRef<SVGSVGElement>(null);
  const inspectorRef = useRef<HTMLElement>(null);
  const drag = useRef<{ id: number; sx: number; sy: number; vx: number; vy: number; moved: boolean } | null>(null);

  const gateway = devices.find((d) => d.isGateway) ?? null;
  const shown = useMemo(() => visibleDevices(devices, filter, query), [devices, filter, query]);
  const counts = useMemo(() => filterCounts(devices, query), [devices, query]);
  const layout = useMemo(() => buildTopologyLayout(gateway ? [gateway, ...shown] : shown, mode), [gateway, shown, mode]);
  const selected = devices.find((d) => d.id === selectedId) ?? null;

  const W = layout.width;
  const H = layout.height;

  // ---------------------------------------------------------------- zoom & pan
  /** Zoom by `factor`, keeping the middle of the canvas still. */
  const zoom = (factor: number) =>
    setView((v) => {
      const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.k * factor));
      const r = k / v.k;
      return { k, x: W / 2 - (W / 2 - v.x) * r, y: H / 2 - (H / 2 - v.y) * r };
    });
  const resetView = () => setView({ k: 1, x: 0, y: 0 });

  /** SVG units per screen pixel (the canvas is scaled to fit its box). */
  const unitsPerPx = () => {
    const box = svgRef.current?.getBoundingClientRect();
    return box && box.width && box.height ? Math.max(W / box.width, H / box.height) : 1;
  };

  const onPointerDown = (e: PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || (e.target as Element).closest("[data-node]")) return; // nodes are for selecting
    drag.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const u = unitsPerPx();
    const dx = (e.clientX - d.sx) * u;
    const dy = (e.clientY - d.sy) * u;
    if (Math.abs(dx) + Math.abs(dy) > 2) d.moved = true;
    setView((v) => ({ ...v, x: d.vx + dx, y: d.vy + dy }));
  };
  const endDrag = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.moved) setSelectedId(null); // a plain click on empty space clears the selection
  };

  const select = (id: number) => {
    setSelectedId((cur) => {
      const next = cur === id ? null : id;
      if (next !== null && typeof window !== "undefined" && window.innerWidth < 1024) {
        requestAnimationFrame(() => inspectorRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
      }
      return next;
    });
  };
  const onNodeKey = (e: KeyboardEvent, id: number) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      select(id);
    } else if (e.key === "Escape") {
      setSelectedId(null);
    }
  };

  const changeMode = (m: LayoutMode) => {
    setMode(m);
    resetView();
  };

  return (
    <div className="space-y-4">
      {/* ------------------------------------------------------------ toolbar */}
      <div className="card flex flex-wrap items-center gap-2.5 p-3 sm:gap-3">
        <div className="inline-flex rounded-lg bg-panel-2 p-0.5" role="group" aria-label="Layout">
          {(["radial", "grouped"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => changeMode(m)}
              className={`rounded-md px-3 py-1.5 text-[13px] font-medium transition ${
                mode === m ? "bg-panel text-fg shadow-sm" : "text-muted hover:text-fg"
              }`}
            >
              {m === "radial" ? "Radial" : "Grouped"}
            </button>
          ))}
        </div>

        <div className="ml-auto inline-flex shrink-0 items-center gap-0.5 sm:order-4" role="group" aria-label="Zoom">
          <button type="button" className="btn btn-ghost size-9 px-0" onClick={() => zoom(1 / ZOOM_STEP)} title="Zoom out" aria-label="Zoom out">
            <Minus className="size-4" />
          </button>
          <span className="w-11 text-center text-xs tabular-nums text-muted">{Math.round(view.k * 100)}%</span>
          <button type="button" className="btn btn-ghost size-9 px-0" onClick={() => zoom(ZOOM_STEP)} title="Zoom in" aria-label="Zoom in">
            <Plus className="size-4" />
          </button>
          <button type="button" className="btn btn-ghost size-9 px-0" onClick={resetView} title="Reset view" aria-label="Reset view">
            <RotateCcw className="size-4" />
          </button>
        </div>

        <label className="relative w-full min-w-0 sm:order-2 sm:w-auto sm:min-w-[200px] sm:flex-1 sm:max-w-xs">
          <span className="sr-only">Search devices</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-subtle" />
          <input
            className="input w-full pl-8"
            type="search"
            placeholder="Search IP, MAC, name, vendor…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>

        <div className="flex max-w-full flex-wrap gap-1.5 sm:order-3" role="group" aria-label="Filter devices">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={`pill gap-1.5 py-1 transition ${
                filter === f.key ? "bg-accent text-white" : "bg-panel-2 text-muted hover:text-fg"
              }`}
            >
              {f.label}
              <span className={`tabular-nums ${filter === f.key ? "opacity-80" : "text-subtle"}`}>{counts[f.key]}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-3 sm:gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* ---------------------------------------------------------- canvas */}
        <div className="card relative overflow-hidden">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="xMidYMid meet"
            style={{ aspectRatio: `${W} / ${H}` }}
            className="max-h-[min(70dvh,760px)] min-h-[280px] w-full cursor-grab touch-none select-none active:cursor-grabbing sm:min-h-[340px]"
            role="group"
            aria-label={`Network topology: gateway and ${shown.length} device${shown.length === 1 ? "" : "s"}. Drag to pan.`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
              {/* cluster backgrounds (grouped mode) */}
              {layout.groups.map((g) => (
                <g key={g.key}>
                  <rect x={g.box.x} y={g.box.y} width={g.box.w} height={g.box.h} rx={18} fill="var(--panel-2)" stroke="var(--border)" opacity={0.7} />
                  <text x={g.x} y={g.y} textAnchor="middle" fontSize={12} fontWeight={600} fill="var(--muted)" {...HALO}>
                    {g.label} · {g.count}
                  </text>
                </g>
              ))}

              {/* internet uplink */}
              <line
                x1={layout.wan.x}
                y1={layout.wan.y}
                x2={layout.gateway.x}
                y2={layout.gateway.y}
                stroke="var(--border-strong)"
                strokeWidth={1.5}
                strokeDasharray="4 4"
              />

              {/* links: colour and dash show latency/loss health */}
              {layout.nodes.map(({ device: d, x, y }) => {
                const s = LINK_STYLE[linkHealth(d)];
                const isSel = d.id === selectedId;
                return (
                  <line
                    key={`l${d.id}`}
                    x1={layout.gateway.x}
                    y1={layout.gateway.y}
                    x2={x}
                    y2={y}
                    stroke={s.stroke}
                    strokeDasharray={s.dash}
                    strokeWidth={isSel ? 2.5 : 1.25}
                    opacity={selectedId == null || isSel ? 0.75 : 0.25}
                  />
                );
              })}

              {/* internet */}
              <g>
                <circle cx={layout.wan.x} cy={layout.wan.y} r={18} fill="var(--panel-2)" stroke="var(--border)" />
                <text x={layout.wan.x} y={layout.wan.y + 4} textAnchor="middle" fontSize={10} fontWeight={600} fill="var(--muted)">
                  WAN
                </text>
                <text x={layout.wan.x + 26} y={layout.wan.y + 4} fontSize={11} fill="var(--subtle)">
                  Internet
                </text>
              </g>

              {/* gateway hub */}
              <g
                data-node
                role="button"
                tabIndex={gateway ? 0 : -1}
                aria-pressed={gateway ? selectedId === gateway.id : undefined}
                aria-label={gateway ? `Gateway ${gateway.ip}` : "Gateway (not found yet)"}
                className="group cursor-pointer outline-none"
                transform={`translate(${layout.gateway.x} ${layout.gateway.y})`}
                onClick={() => gateway && select(gateway.id)}
                onKeyDown={(e) => gateway && onNodeKey(e, gateway.id)}
              >
                <circle
                  r={GATEWAY_R + 7}
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth={2.5}
                  className={selectedId != null && selectedId === gateway?.id ? "opacity-100" : "opacity-0 group-focus-visible:opacity-100"}
                />
                <circle r={GATEWAY_R} fill="var(--fg)" />
                <KIND_ICON.router.icon x={-11} y={-17} width={22} height={22} color="var(--bg)" strokeWidth={1.9} />
                <text y={14} textAnchor="middle" fontSize={9} fontWeight={600} fill="var(--bg)">
                  Router
                </text>
                <text y={GATEWAY_R + 18} textAnchor="middle" fontSize={11} fill="var(--muted)" className="font-mono" {...HALO}>
                  {gateway?.ip ?? "gateway"}
                </text>
              </g>

              {/* devices */}
              {layout.nodes.map(({ device: d, kind, x, y }) => {
                const Icon = KIND_ICON[kind].icon;
                const isSel = d.id === selectedId;
                const up = d.status === "up";
                const label = deviceLabel(d);
                const health = linkHealth(d);
                return (
                  <g
                    key={d.id}
                    data-node
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSel}
                    aria-label={`${label}, ${d.ip}, ${up ? "online" : "offline"}${d.riskyPorts ? `, ${d.riskyPorts} risky ports` : ""}`}
                    className="group cursor-pointer outline-none"
                    transform={`translate(${x} ${y})`}
                    onClick={() => select(d.id)}
                    onKeyDown={(e) => onNodeKey(e, d.id)}
                    opacity={selectedId == null || isSel ? 1 : 0.6}
                  >
                    <title>{`${label} — ${d.ip}`}</title>
                    <circle
                      r={NODE_R + 6}
                      fill="none"
                      stroke="var(--accent)"
                      strokeWidth={2.5}
                      className={isSel ? "opacity-100" : "opacity-0 group-focus-visible:opacity-100"}
                    />
                    <circle r={NODE_R} fill="var(--panel)" stroke={ringColor(d)} strokeWidth={2.25} />
                    <Icon x={-8} y={-8} width={16} height={16} color={up ? "var(--fg)" : "var(--subtle)"} strokeWidth={1.9} />
                    {/* status dot */}
                    <circle cx={11} cy={11} r={4.5} fill={up ? "var(--ok)" : "var(--subtle)"} stroke="var(--panel)" strokeWidth={2} />
                    {/* risky ports badge */}
                    {d.riskyPorts > 0 ? (
                      <g transform="translate(-13 -13)">
                        <circle r={7} fill="var(--bad)" stroke="var(--panel)" strokeWidth={1.5} />
                        <text y={3.5} textAnchor="middle" fontSize={10} fontWeight={700} fill="#fff">
                          !
                        </text>
                      </g>
                    ) : null}
                    {/* latency pill */}
                    {up && d.lastRtt != null ? (
                      <g transform={`translate(${NODE_R - 2} ${-NODE_R - 16})`}>
                        <rect width={40} height={15} rx={7.5} fill="var(--panel)" stroke={LINK_STYLE[health].stroke} strokeWidth={1} />
                        <text x={20} y={10.5} textAnchor="middle" fontSize={9} fill="var(--muted)" className="tabular-nums">
                          {fmtMs(d.lastRtt)} ms
                        </text>
                      </g>
                    ) : null}
                    <text y={NODE_R + 15} textAnchor="middle" fontSize={11} fill={up ? "var(--fg)" : "var(--muted)"} {...HALO}>
                      {shortLabel(label)}
                    </text>
                    <text y={NODE_R + 29} textAnchor="middle" fontSize={10} fill="var(--subtle)" className="font-mono" {...HALO}>
                      {d.ip}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>

          {shown.length === 0 ? (
            <p className="pointer-events-none absolute inset-x-0 bottom-6 text-center text-sm text-muted">
              No devices match {query ? `“${query}”` : "this filter"}.
            </p>
          ) : null}

          {/* link legend */}
          <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border px-4 py-2.5 text-xs text-muted">
            {(["good", "fair", "poor", "down"] as const).map((h) => (
              <span key={h} className="inline-flex items-center gap-1.5">
                <svg width="22" height="6" aria-hidden="true">
                  <line x1="0" y1="3" x2="22" y2="3" stroke={LINK_STYLE[h].stroke} strokeWidth="2" strokeDasharray={LINK_STYLE[h].dash} />
                </svg>
                {LINK_STYLE[h].label}
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="size-3.5 text-bad" /> Risky open ports
            </span>
          </div>
        </div>

        {/* ---------------------------------------------------------- inspector */}
        <aside ref={inspectorRef} className="card h-fit p-4 lg:sticky lg:top-16" aria-live="polite">
          {selected ? <Inspector d={selected} onClose={() => setSelectedId(null)} /> : <InspectorEmpty />}
        </aside>
      </div>
    </div>
  );
}

function InspectorEmpty() {
  return (
    <div className="py-6 text-center">
      <p className="text-sm font-medium">No device selected</p>
      <p className="mt-1 text-[13px] text-muted">Click a device on the map, or tab to it and press Enter, to see its details here.</p>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="min-w-0 truncate text-right text-[13px]">{children}</dd>
    </div>
  );
}

function Inspector({ d, onClose }: { d: TopoDevice; onClose: () => void }) {
  const [blockMins, setBlockMins] = useState<number>(15);
  const up = d.status === "up";
  const kind = deviceKind(d);
  const health = linkHealth(d);
  return (
    <div>
      <div className="flex items-start gap-3">
        <DeviceIcon device={d} size="lg" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[15px] font-semibold">{deviceLabel(d)}</h2>
          <p className="text-[13px] text-muted">{d.isGateway ? "Gateway" : KIND_ICON[kind].label}</p>
          <div className="mt-1">
            <StatusDot up={up} label />
          </div>
        </div>
        <button type="button" className="btn btn-ghost -mr-1 -mt-1 px-1.5" onClick={onClose} aria-label="Close details">
          <X className="size-4" />
        </button>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {d.trusted ? <Tag tone="ok">Trusted</Tag> : <Tag tone="warn">Untrusted</Tag>}
        {d.blocked ? <Tag tone="bad">Blocked</Tag> : null}
        {d.riskyPorts > 0 ? <Tag tone="bad">{d.riskyPorts} risky port{d.riskyPorts === 1 ? "" : "s"}</Tag> : null}
      </div>

      <dl className="mt-3 divide-y divide-border">
        <Row label="IP address">
          <span className="font-mono">{d.ip}</span>
        </Row>
        <Row label="MAC address">
          <span className="font-mono">{d.mac}</span>
        </Row>
        <Row label="Vendor">{d.vendor ?? <span className="text-subtle">—</span>}</Row>
        <Row label="Hostname">{d.hostname ?? <span className="text-subtle">—</span>}</Row>
        <Row label="Uptime (24 h)">
          {d.uptime != null ? (
            <span className={d.uptime < 90 ? "text-warn" : ""}>{d.uptime.toFixed(1)}%</span>
          ) : (
            <span className="text-subtle">—</span>
          )}
        </Row>
        <Row label="Latency">
          {d.lastRtt != null ? (
            <span style={{ color: LINK_STYLE[health].stroke }}>{fmtMs(d.lastRtt)} ms</span>
          ) : (
            <span className="text-subtle">—</span>
          )}
        </Row>
        <Row label="Packet loss">
          {d.lastLoss != null ? (
            <span className={d.lastLoss > 0 ? "text-bad" : ""}>{d.lastLoss.toFixed(0)}%</span>
          ) : (
            <span className="text-subtle">—</span>
          )}
        </Row>
        <Row label="Open ports">
          {d.openPorts}
          {d.riskyPorts ? <span className="text-bad"> ({d.riskyPorts} risky)</span> : null}
        </Row>
      </dl>

      <div className="mt-4 flex flex-wrap gap-2">
        <ActionButton action={setTrusted.bind(null, d.id, !d.trusted)}>{d.trusted ? "Untrust" : "Trust"}</ActionButton>
        <ActionButton action={scanDevice.bind(null, d.ip)} title="Queue a port scan on the agent">
          Scan ports
        </ActionButton>
        {d.isGateway ? null : d.blocked ? (
          <ActionButton action={unblockIp.bind(null, d.ip, d.mac)}>Unblock</ActionButton>
        ) : (
          <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto">
            <select
              aria-label="Quarantine duration"
              value={blockMins}
              onChange={(e) => setBlockMins(Number(e.target.value))}
              className="input min-w-0 flex-1 py-1.5 text-xs sm:w-28 sm:flex-none sm:py-1"
            >
              {BLOCK_DURATIONS.map((opt) => (
                <option key={opt.minutes} value={opt.minutes}>
                  {opt.label}
                </option>
              ))}
            </select>
            <ActionButton
              className="btn btn-danger"
              action={blockIp.bind(null, d.ip, d.mac, blockMins)}
              confirm={`Block ${deviceLabel(d)} (${d.ip})${blockMins > 0 ? ` for ${blockMins >= 60 ? `${blockMins / 60}h` : `${blockMins}m`}` : ""}?`}
            >
              Block
            </ActionButton>
          </div>
        )}
      </div>
      <Link href={`/dashboard/devices/${d.id}`} className="mt-3 inline-flex items-center gap-1 text-[13px] text-accent hover:underline">
        Open device page <ExternalLink className="size-3.5" />
      </Link>
    </div>
  );
}
