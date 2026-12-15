import Link from "next/link";
import type { ReactNode } from "react";
import {
  Router,
  Smartphone,
  Laptop,
  Printer,
  Tv,
  Camera,
  Cpu,
  HardDrive,
  Server,
  MonitorSmartphone,
  Inbox,
  type LucideIcon,
} from "lucide-react";
import { RANGES, deviceKind, healthLabel, type DeviceKind, type RangeKey } from "@/lib/net";

/* ---------------------------------------------------------------- layout */

export function PageHeader({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.022em] sm:text-[26px] lg:text-[28px]">{title}</h1>
        {description ? <p className="mt-1 text-[13.5px] text-muted sm:mt-1.5 sm:text-[15px]">{description}</p> : null}
      </div>
      {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
    </div>
  );
}

const TONE_ICON: Record<string, string> = {
  blue: "bg-[#0a84ff]/12 text-[#0a84ff]",
  green: "bg-[#30d158]/14 text-[#28a745] dark:text-[#30d158]",
  orange: "bg-[#ff9f0a]/14 text-[#d07a00]",
  red: "bg-[#ff453a]/13 text-[#e5342a]",
  purple: "bg-[#bf5af2]/13 text-[#a540d9]",
  teal: "bg-[#30c9b0]/14 text-[#16a08a]",
};

export function Stat({
  label,
  value,
  unit,
  hint,
  tone,
  icon: Icon,
  iconTone = "blue",
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  hint?: ReactNode;
  tone?: "ok" | "warn" | "bad";
  icon?: LucideIcon;
  iconTone?: keyof typeof TONE_ICON;
}) {
  const color = tone === "bad" ? "text-bad" : tone === "warn" ? "text-warn" : "text-fg";
  return (
    <div className="card card-hover px-3.5 py-3 sm:px-5 sm:py-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 text-[12.5px] font-medium text-muted sm:text-[13px]">{label}</div>
        {Icon ? (
          <div className={`flex size-7 shrink-0 items-center justify-center rounded-[10px] sm:size-8 ${TONE_ICON[iconTone]}`}>
            <Icon className="size-3.5 sm:size-4" strokeWidth={2} />
          </div>
        ) : null}
      </div>
      <div
        className={`mt-1.5 flex flex-wrap items-baseline gap-x-1 gap-y-0.5 text-[22px] leading-none font-semibold tracking-[-0.03em] tabular-nums sm:text-[28px] ${color}`}
      >
        {value}
        {unit ? <span className="text-[13px] font-medium tracking-normal text-muted sm:text-[15px]">{unit}</span> : null}
      </div>
      {hint ? <div className="mt-2 text-xs text-subtle sm:mt-2.5">{hint}</div> : null}
    </div>
  );
}

/* ---------------------------------------------------------------- health ring */

export function HealthRing({ score, size = 132 }: { score: number | null; size?: number }) {
  const { label, tone } = healthLabel(score);
  const stroke = 11;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = score == null ? 0 : score / 100;
  const color =
    tone === "ok" ? "var(--ok)" : tone === "warn" ? "var(--warn)" : tone === "bad" ? "var(--bad)" : "var(--subtle)";
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--panel-2)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          style={{ transition: "stroke-dashoffset 900ms cubic-bezier(0.22,1,0.36,1)" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <div className="text-[30px] leading-none font-semibold tracking-[-0.03em] tabular-nums">{score ?? "—"}</div>
        <div className="mt-1 text-[11.5px] font-medium" style={{ color }}>
          {label}
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- badges */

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

export function Tag({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "ok" | "warn" | "bad" | "accent";
}) {
  const cls = {
    neutral: "bg-panel-2 text-muted",
    ok: "bg-ok-soft text-ok",
    warn: "bg-warn-soft text-warn",
    bad: "bg-bad-soft text-bad",
    accent: "bg-accent-soft text-accent",
  }[tone];
  return <span className={`pill ${cls}`}>{children}</span>;
}

/* ---------------------------------------------------------------- device icons */

const KIND_ICON: Record<DeviceKind, { icon: LucideIcon; cls: string; label: string }> = {
  router: { icon: Router, cls: "bg-[#0a84ff]/12 text-[#0a84ff]", label: "Router" },
  phone: { icon: Smartphone, cls: "bg-[#bf5af2]/12 text-[#a540d9]", label: "Phone" },
  laptop: { icon: Laptop, cls: "bg-[#64d2ff]/16 text-[#1e8bc3]", label: "Computer" },
  printer: { icon: Printer, cls: "bg-[#ff9f0a]/14 text-[#d07a00]", label: "Printer" },
  tv: { icon: Tv, cls: "bg-[#5e5ce6]/13 text-[#5e5ce6]", label: "TV" },
  camera: { icon: Camera, cls: "bg-[#ff453a]/12 text-[#e5342a]", label: "Camera" },
  iot: { icon: Cpu, cls: "bg-[#30c9b0]/14 text-[#16a08a]", label: "IoT" },
  nas: { icon: HardDrive, cls: "bg-[#8e8e93]/15 text-[#636366] dark:text-[#aeaeb2]", label: "Storage" },
  server: { icon: Server, cls: "bg-[#8e8e93]/15 text-[#636366] dark:text-[#aeaeb2]", label: "Server" },
  unknown: { icon: MonitorSmartphone, cls: "bg-panel-2 text-muted", label: "Device" },
};

export function DeviceIcon({
  device,
  size = "md",
}: {
  device: { isGateway?: boolean; vendor?: string | null; hostname?: string | null; name?: string | null };
  size?: "sm" | "md" | "lg";
}) {
  const k = KIND_ICON[deviceKind(device)];
  const box = size === "lg" ? "size-12 rounded-[14px]" : size === "sm" ? "size-7 rounded-lg" : "size-9 rounded-[11px]";
  const ic = size === "lg" ? "size-6" : size === "sm" ? "size-3.5" : "size-[18px]";
  return (
    <span className={`inline-flex shrink-0 items-center justify-center ${box} ${k.cls}`} title={k.label}>
      <k.icon className={ic} strokeWidth={1.85} />
    </span>
  );
}

export { KIND_ICON };

/* ---------------------------------------------------------------- empty + controls */

export function Empty({ title, children, icon: Icon = Inbox }: { title: string; children?: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-3 flex size-11 items-center justify-center rounded-full bg-panel-2 text-subtle">
        <Icon className="size-5" strokeWidth={1.75} />
      </div>
      <div className="text-[14px] font-medium">{title}</div>
      {children ? <div className="mt-1 max-w-sm text-[13px] text-muted">{children}</div> : null}
    </div>
  );
}

/** Apple-style segmented control for time ranges. */
export function RangeTabs({ current, basePath }: { current: RangeKey; basePath: string }) {
  return (
    <div className="inline-flex max-w-full overflow-x-auto rounded-full bg-panel-3/60 p-0.5 dark:bg-panel-2">
      {(Object.keys(RANGES) as RangeKey[]).map((r) => (
        <Link
          key={r}
          href={`${basePath}?range=${r}`}
          scroll={false}
          className={`rounded-full px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-all duration-200 sm:py-1 ${
            r === current ? "bg-panel text-fg shadow-sm" : "text-muted hover:text-fg"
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
    <div className="flex h-8 items-stretch gap-[2px] sm:h-9 sm:gap-[3px]">
      {slots.map((p, i) => (
        <div
          key={i}
          title={p == null ? "No data" : `${p}% up`}
          className={`flex-1 rounded-[4px] transition-opacity hover:opacity-70 ${
            p == null ? "bg-panel-2" : p >= 99 ? "bg-ok" : p >= 80 ? "bg-warn" : "bg-bad"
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
