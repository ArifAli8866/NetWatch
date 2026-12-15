"use client";

import { useActionState, useState } from "react";
import { runTool } from "@/app/actions";

const TOOLS = [
  { v: "ping", l: "Ping", ph: "8.8.8.8" },
  { v: "traceroute", l: "Traceroute", ph: "google.com" },
  { v: "dns", l: "DNS lookup", ph: "fast.edu.pk" },
  { v: "scan", l: "Port scan", ph: "192.168.1.10" },
  { v: "speedtest", l: "Speed test", ph: "" },
];

export function ToolForm() {
  const [state, action, pending] = useActionState(runTool, undefined);
  const [type, setType] = useState("ping");
  const tool = TOOLS.find((t) => t.v === type)!;
  return (
    <form action={action} className="mt-4 space-y-3">
      <div>
        <span className="label" id="tool-label">Tool</span>
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-panel-2 p-1 sm:grid-cols-3" role="group" aria-labelledby="tool-label">
          {TOOLS.map((t) => (
            <button
              type="button"
              key={t.v}
              aria-pressed={type === t.v}
              onClick={() => setType(t.v)}
              className={`rounded-md px-2 py-1.5 text-xs font-medium ${type === t.v ? "bg-panel text-fg shadow-sm" : "text-muted hover:text-fg"}`}
            >
              {t.l}
            </button>
          ))}
        </div>
        <input type="hidden" name="type" value={type} />
      </div>
      {type !== "speedtest" ? (
        <div>
          <label className="label" htmlFor="target">Host or IP</label>
          <input id="target" name="target" required className="input mono" placeholder={tool.ph} />
        </div>
      ) : (
        <p className="text-xs text-muted">Measures download and upload speed from the agent machine.</p>
      )}
      {type === "dns" ? (
        <div>
          <label className="label" htmlFor="record">Record type</label>
          <select id="record" name="record" className="input">
            {["A", "AAAA", "MX", "NS", "TXT", "CNAME", "PTR", "SOA"].map((r) => <option key={r}>{r}</option>)}
          </select>
        </div>
      ) : null}
      <button className="btn btn-primary w-full" disabled={pending}>{pending ? "Queuing…" : `Run ${tool.l.toLowerCase()}`}</button>
      {state?.error ? <p className="text-xs text-bad" aria-live="polite">{state.error}</p> : null}
      {state?.ok ? <p className="text-xs text-ok" aria-live="polite">{state.ok}</p> : null}
    </form>
  );
}
