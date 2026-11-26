import Link from "next/link";
import type { ReactNode } from "react";
import { RANGES, type RangeKey } from "@/lib/net";

export function PageHeader({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {description ? <p className="mt-1 text-sm text-muted">{description}</p> : null}
      </div>
      {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
    </div>
  );
}

export function Stat({
  label,
  value,
  unit,
  hint,
  tone,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  hint?: ReactNode;
  tone?: "ok" | "warn" | "bad";
}) {
  const color = tone === "bad" ? "text-bad" : tone === "warn" ? "text-warn" : "text-fg";
  return (
    <div className="card px-5 py-4">
      <div className="text-[13px] text-muted">{label}</div>
      <div className={`mt-2 flex items-baseline gap-1 text-[26px] leading-none font-semibold tracking-tight tabular-nums ${color}`}>
        {value}
        {unit ? <span className="text-sm font-normal text-muted">{unit}</span> : null}
      </div>
      {hint ? <div className="mt-2 text-xs text-subtle">{hint}</div> : null}
    </div>
  );
}

const SEV: Record<string, string> = {
  critical: "bg-bad text-white",
  high: "bg-bad-soft text-bad",
  medium: "bg-warn-soft text-warn",
  low: "bg-panel-2 text-muted",
};
export function SeverityBadge({ severity }: { severity: string }) {
  return <span className={`pill capitalize ${SEV[severity] ?? SEV.low}`}>{severity}</span>;
}

export function StatusDot({ up, label }: { up: boolean; label?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`relative inline-flex size-2 rounded-full ${up ? "bg-ok" : "bg-subtle/60"}`}>
        {up ? <span className="absolute inset-0 animate-ping rounded-full bg-ok opacity-30" /> : null}
      </span>
      {label ? <span className={`text-[13px] ${up ? "text-fg" : "text-muted"}`}>{up ? "Online" : "Offline"}</span> : null}
    </span>
  );
}

export function Tag({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "ok" | "warn" | "bad" | "accent" }) {
  const cls = {
    neutral: "bg-panel-2 text-muted",
    ok: "bg-ok-soft text-ok",
    warn: "bg-warn-soft text-warn",
    bad: "bg-bad-soft text-bad",
    accent: "bg-accent-soft text-accent",
  }[tone];
  return <span className={`pill ${cls}`}>{children}</span>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="text-sm font-medium">{title}</div>
      {children ? <div className="mt-1 max-w-sm text-[13px] text-muted">{children}</div> : null}
    </div>
  );
}

export function RangeTabs({ current, basePath }: { current: RangeKey; basePath: string }) {
  return (
    <div className="inline-flex rounded-lg border border-line bg-panel p-0.5">
      {(Object.keys(RANGES) as RangeKey[]).map((r) => (
        <Link
          key={r}
          href={`${basePath}?range=${r}`}
          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
            r === current ? "bg-panel-2 text-fg" : "text-muted hover:text-fg"
          }`}
        >
          {r}
        </Link>
      ))}
    </div>
  );
}

export function UptimeStrip({ hours, now }: { hours: { t: number; pct: number }[]; now: number }) {
  // 24 hourly slots, oldest on the left
  const cur = Math.floor(now / 3600_000) * 3600_000;
  const slots = Array.from({ length: 24 }, (_, i) => {
    const hourStart = cur - (23 - i) * 3600_000;
    return hours.find((h) => Math.abs(h.t - hourStart) < 1800_000)?.pct ?? null;
  });
  return (
    <div className="flex h-8 items-stretch gap-[3px]">
      {slots.map((p, i) => (
        <div
          key={i}
          title={p == null ? "No data" : `${p}% up`}
          className={`flex-1 rounded-[3px] ${
            p == null ? "bg-panel-2" : p >= 99 ? "bg-ok/80" : p >= 80 ? "bg-warn/80" : "bg-bad/80"
          }`}
        />
      ))}
    </div>
  );
}

export function ActionStatus({ status }: { status: string }) {
  const tone = status === "done" ? "ok" : status === "failed" ? "bad" : status === "cancelled" ? "neutral" : "warn";
  return <Tag tone={tone}>{status}</Tag>;
}
