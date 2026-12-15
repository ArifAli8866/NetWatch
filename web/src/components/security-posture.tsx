import Link from "next/link";
import { ArrowUpRight, ShieldAlert, ShieldCheck } from "lucide-react";
import { ActionButton } from "@/components/action-button";
import { Tag } from "@/components/ui";
import { captureSecurityBaseline, clearSecurityBaseline } from "@/app/actions";
import type { SecurityAuditSummary } from "@/lib/security-audit";
import { timeAgo } from "@/lib/net";

const GRADE_STYLE: Record<SecurityAuditSummary["tone"], string> = {
  ok: "bg-ok-soft text-ok border-ok/25",
  warn: "bg-warn-soft text-warn border-warn/25",
  bad: "bg-bad-soft text-bad border-bad/25",
  neutral: "bg-panel-2 text-muted border-line",
};

const SEV_TONE = { critical: "bad", high: "bad", medium: "warn", low: "accent" } as const;

export function SecurityPosturePanel({ audit, compact = false }: { audit: SecurityAuditSummary; compact?: boolean }) {
  const driftTotal =
    audit.drift.newDevices.length +
    audit.drift.missingDevices.length +
    audit.drift.macChanges.length +
    audit.drift.newRiskyPorts.length;

  return (
    <section id="baseline" className="card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3 sm:gap-4">
        <div className="flex min-w-0 items-center gap-3.5 sm:gap-4">
          <div className={`flex size-12 shrink-0 items-center justify-center rounded-2xl border text-[22px] font-bold sm:size-14 sm:text-[26px] ${GRADE_STYLE[audit.tone]}`}>
            {audit.grade}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15.5px] font-semibold tracking-tight sm:text-[16px]">Security Posture &amp; Baseline Drift</h2>
              {audit.score != null ? <span className="pill bg-panel-2 font-mono text-muted">{audit.score}/100</span> : null}
            </div>
            <p className="mt-0.5 text-xs text-muted">
              {audit.drift.hasBaseline
                ? `Baseline captured ${timeAgo(audit.drift.capturedAt)} · ${driftTotal === 0 ? "No drift detected" : `${driftTotal} drift event(s)`}`
                : "Capture a baseline snapshot of verified devices & ports to track LAN drift."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ActionButton className="btn py-1.5 text-xs" action={captureSecurityBaseline}>
            {audit.drift.hasBaseline ? "Refresh baseline" : "Snapshot baseline"}
          </ActionButton>
          {!compact && audit.drift.hasBaseline ? (
            <ActionButton className="btn btn-ghost py-1.5 text-xs" action={clearSecurityBaseline}>
              Clear
            </ActionButton>
          ) : null}
          {compact ? (
            <Link href="/dashboard/defence#baseline" className="btn btn-ghost py-1.5 text-xs">
              Open Defence <ArrowUpRight className="size-3.5" />
            </Link>
          ) : null}
        </div>
      </div>

      {!compact ? (
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          <div className="min-w-0">
            <div className="mb-2 text-xs font-medium text-muted">Posture findings</div>
            {audit.findings.length ? (
              <ul className="space-y-2">
                {audit.findings.map((f) => (
                  <li key={f.id} className="flex flex-wrap items-start justify-between gap-2.5 rounded-xl border border-line bg-panel-2/40 p-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Tag tone={SEV_TONE[f.severity]}>{f.severity}</Tag>
                        <span className="text-[13px] font-medium break-words">{f.title}</span>
                      </div>
                      <p className="mt-1 text-xs text-muted break-words">{f.detail}</p>
                    </div>
                    <Link href={f.href} className="btn shrink-0 px-2.5 py-1 text-xs">
                      {f.actionLabel}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex items-center gap-2 rounded-xl bg-ok-soft/60 px-3.5 py-3 text-xs font-medium text-ok">
                <ShieldCheck className="size-4 shrink-0" /> All baseline security checks look clean.
              </div>
            )}
          </div>

          <div className="min-w-0">
            <div className="mb-2 text-xs font-medium text-muted">Baseline comparison</div>
            {!audit.drift.hasBaseline ? (
              <div className="rounded-xl border border-line bg-panel-2/40 p-3.5 text-xs text-muted">
                No baseline saved yet. Trust your known devices first, then click <b>Snapshot baseline</b>.
              </div>
            ) : driftTotal === 0 ? (
              <div className="flex items-center gap-2 rounded-xl bg-ok-soft/60 px-3.5 py-3 text-xs font-medium text-ok">
                <ShieldCheck className="size-4 shrink-0" /> Zero drift: hosts, MAC mappings, and open risky ports match your snapshot.
              </div>
            ) : (
              <div className="space-y-2 text-xs">
                {audit.drift.macChanges.map((m) => (
                  <div key={m.ip} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-bad/30 bg-bad-soft/50 px-3 py-2">
                    <span className="flex items-center gap-1.5 font-medium text-bad">
                      <ShieldAlert className="size-3.5 shrink-0" /> MAC changed for {m.ip}
                    </span>
                    <Link href={`/dashboard/devices/${m.id}`} className="font-mono break-all underline">{m.actualMac}</Link>
                  </div>
                ))}
                {audit.drift.newRiskyPorts.map((p) => (
                  <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-bad/30 bg-bad-soft/50 px-3 py-2">
                    <span className="min-w-0 font-medium text-bad break-words">{p.label} opened risky port(s): {p.ports.join(", ")}</span>
                    <Link href={`/dashboard/devices/${p.id}`} className="shrink-0 underline">Inspect</Link>
                  </div>
                ))}
                {audit.drift.newDevices.map((d) => (
                  <div key={d.mac} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warn/30 bg-warn-soft/45 px-3 py-2">
                    <span className="min-w-0 font-medium break-words">New host: {d.label} ({d.ip})</span>
                    <Link href={`/dashboard/devices/${d.id}`} className="shrink-0 underline">Open</Link>
                  </div>
                ))}
                {audit.drift.missingDevices.map((m) => (
                  <div key={m.mac} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel-2/45 px-3 py-2 text-muted">
                    <span className="min-w-0 break-words">Missing from inventory: {m.label} ({m.ip})</span>
                    <span className="mono break-all">{m.mac}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : audit.findings.length ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {audit.findings.slice(0, 3).map((f) => (
            <Link key={f.id} href={f.href} className="pill bg-panel-2 text-xs text-fg hover:bg-panel-3">
              {f.title}
            </Link>
          ))}
        </div>
      ) : null}
    </section>
  );
}
