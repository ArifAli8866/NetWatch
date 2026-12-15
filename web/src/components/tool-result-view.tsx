"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { RISKY_PORTS } from "@/lib/net";
import { parseDnsOutput, parsePingOutput, parseTracerouteOutput } from "@/lib/tool-parsers";

/** Visual structured renderer for diagnostic tool runs with collapsible raw text fallback. */
export function ToolResultView({ type, result }: { type: string; result: unknown }) {
  const [showRaw, setShowRaw] = useState(false);

  if (typeof result === "string") {
    return <RawPre text={result} />;
  }
  const o = result as Record<string, unknown>;
  if (o.error) {
    return <div className="mt-3 rounded-lg bg-bad-soft px-3 py-2 text-xs font-medium text-bad">Error: {String(o.error)}</div>;
  }

  if (type === "speedtest") {
    return (
      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {[
          ["Download", `${o.download_mbps ?? "—"} Mbps`],
          ["Upload", `${o.upload_mbps ?? "—"} Mbps`],
          ["Latency", `${o.ping_ms ?? "—"} ms`],
          ["Server", String(o.server ?? "cloudflare")],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl bg-panel-2/75 px-3.5 py-2.5">
            <div className="text-[11px] text-muted">{k}</div>
            <div className="mt-0.5 truncate font-mono text-[13.5px] font-semibold text-fg">{v}</div>
          </div>
        ))}
      </div>
    );
  }

  if (type === "scan" && Array.isArray(o.ports)) {
    const ports = o.ports as { port: number; protocol?: string; service?: string }[];
    if (!ports.length) {
      return <p className="mt-2.5 text-xs text-muted">No open ports found.</p>;
    }
    return (
      <div className="mt-3 space-y-2">
        <div className="flex flex-wrap gap-1.5">
          {ports.map((p) => {
            const risky = p.port in RISKY_PORTS;
            return (
              <span
                key={`${p.port}-${p.protocol ?? "tcp"}`}
                title={risky ? RISKY_PORTS[p.port] : undefined}
                className={`pill font-mono ${risky ? "bg-bad-soft text-bad" : "bg-panel-2 text-fg"}`}
              >
                <span>{p.port}/{p.protocol ?? "tcp"}</span>
                {p.service ? <span className="opacity-75">· {p.service}</span> : null}
              </span>
            );
          })}
        </div>
        {ports.some((p) => p.port in RISKY_PORTS) ? (
          <div className="rounded-lg bg-bad-soft/60 px-3 py-2 text-xs text-bad">
            {ports
              .filter((p) => p.port in RISKY_PORTS)
              .map((p) => `${p.port}/tcp (${RISKY_PORTS[p.port]})`)
              .join(" · ")}
          </div>
        ) : null}
      </div>
    );
  }

  const rawOutput = typeof o.output === "string" ? o.output : JSON.stringify(o, null, 2);

  if (type === "traceroute" && typeof o.output === "string") {
    const hops = parseTracerouteOutput(o.output);
    if (hops.length) {
      const maxRtt = Math.max(1, ...hops.map((h) => h.avgMs ?? 0));
      return (
        <div className="mt-3 space-y-2">
          <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-bg/60">
            {hops.map((h) => {
              const width = h.avgMs != null ? Math.max(4, Math.round((h.avgMs / maxRtt) * 100)) : 0;
              return (
                <div key={h.hop} className="grid grid-cols-[2.2rem_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 px-3 py-2 text-xs sm:grid-cols-12">
                  <span className="font-mono text-subtle sm:col-span-1">#{h.hop}</span>
                  <span className={`min-w-0 truncate font-mono sm:col-span-5 ${h.timedOut ? "text-subtle" : "text-fg"}`}>
                    {h.timedOut ? "* (timed out)" : h.host}
                  </span>
                  <span className="text-right font-mono text-muted tabular-nums sm:order-last sm:col-span-2">
                    {h.avgMs != null ? `${h.avgMs.toFixed(1)} ms` : "—"}
                  </span>
                  <div className="col-span-3 h-1.5 overflow-hidden rounded-full bg-panel-2 sm:col-span-4">
                    {!h.timedOut && h.avgMs != null ? (
                      <div className="h-full rounded-full bg-accent" style={{ width: `${width}%` }} />
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
          <RawToggle show={showRaw} onToggle={() => setShowRaw((s) => !s)} raw={rawOutput} />
        </div>
      );
    }
  }

  if (type === "dns" && typeof o.output === "string") {
    const parsed = parseDnsOutput(o.output);
    if (parsed) {
      return (
        <div className="mt-3 space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="pill bg-panel-2 font-mono text-muted">Resolver {parsed.server}</span>
            <span className={`pill font-mono ${parsed.status === "NOERROR" ? "bg-ok-soft text-ok" : "bg-warn-soft text-warn"}`}>
              {parsed.status}
            </span>
            {parsed.latencyMs != null ? <span className="pill bg-accent-soft font-mono text-accent">{parsed.latencyMs} ms</span> : null}
          </div>
          {parsed.records.length ? (
            <div className="overflow-x-auto rounded-xl border border-line bg-bg/60">
              <table className="table">
                <thead>
                  <tr><th>Name</th><th>TTL</th><th>Type</th><th>Value</th></tr>
                </thead>
                <tbody>
                  {parsed.records.map((r, i) => (
                    <tr key={`${r.name}-${r.rtype}-${i}`}>
                      <td className="mono">{r.name}</td>
                      <td className="mono text-muted">{r.ttl}s</td>
                      <td><span className="pill bg-panel-2 font-mono">{r.rtype}</span></td>
                      <td className="mono break-all text-fg">{r.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="rounded-lg bg-panel-2 px-3 py-2 text-xs text-muted">No DNS records returned.</div>
          )}
          <RawToggle show={showRaw} onToggle={() => setShowRaw((s) => !s)} raw={rawOutput} />
        </div>
      );
    }
  }

  if (type === "ping" && typeof o.output === "string") {
    const ping = parsePingOutput(o.output);
    if (ping) {
      return (
        <div className="mt-3 space-y-2">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-xl bg-panel-2/75 px-3 py-2">
              <div className="text-[11px] text-muted">Packets</div>
              <div className="mt-0.5 font-mono text-xs font-semibold">{ping.received} / {ping.sent} ok</div>
            </div>
            <div className="rounded-xl bg-panel-2/75 px-3 py-2">
              <div className="text-[11px] text-muted">Loss</div>
              <div className={`mt-0.5 font-mono text-xs font-semibold ${ping.lossPct > 0 ? "text-bad" : "text-ok"}`}>
                {ping.lossPct}%
              </div>
            </div>
            <div className="rounded-xl bg-panel-2/75 px-3 py-2">
              <div className="text-[11px] text-muted">Avg RTT</div>
              <div className="mt-0.5 font-mono text-xs font-semibold">{ping.avgMs != null ? `${ping.avgMs.toFixed(1)} ms` : "—"}</div>
            </div>
            <div className="rounded-xl bg-panel-2/75 px-3 py-2">
              <div className="text-[11px] text-muted">Min / Max</div>
              <div className="mt-0.5 font-mono text-xs font-semibold">
                {ping.minMs != null && ping.maxMs != null ? `${ping.minMs.toFixed(1)} / ${ping.maxMs.toFixed(1)} ms` : "—"}
              </div>
            </div>
          </div>
          <RawToggle show={showRaw} onToggle={() => setShowRaw((s) => !s)} raw={rawOutput} />
        </div>
      );
    }
  }

  return <RawPre text={rawOutput} />;
}

function RawToggle({ show, onToggle, raw }: { show: boolean; onToggle: () => void; raw: string }) {
  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        className="inline-flex min-h-8 cursor-pointer items-center gap-1 text-[11.5px] font-medium text-muted hover:text-fg"
      >
        {show ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
        {show ? "Hide raw output" : "Raw output"}
      </button>
      {show ? <RawPre text={raw} /> : null}
    </div>
  );
}

function RawPre({ text }: { text: string }) {
  return (
    <pre className="mt-2 max-h-72 overflow-auto rounded-lg bg-panel-2 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted">
      {text}
    </pre>
  );
}
