"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  LayoutGrid,
  MonitorSmartphone,
  Activity,
  Network,
  ShieldAlert,
  Shield,
  Wrench,
  FileText,
  DownloadCloud,
  Settings,
  CornerDownLeft,
  type LucideIcon,
} from "lucide-react";
import { DeviceIcon, KIND_ICON } from "@/components/ui";
import { deviceKind, deviceLabel } from "@/lib/net";

const OPEN_EVENT = "nw-open-palette";
export const openPalette = () => window.dispatchEvent(new Event(OPEN_EVENT));

type Dev = {
  id: number;
  ip: string;
  mac: string;
  name: string | null;
  hostname: string | null;
  vendor: string | null;
  isGateway: boolean;
  status: string;
};
type Entry = { id: string; group: string; label: string; sub?: string; href: string; icon?: LucideIcon; device?: Dev };

const PAGES: Entry[] = [
  { id: "p-overview", group: "Pages", label: "Overview", href: "/dashboard", icon: LayoutGrid },
  { id: "p-devices", group: "Pages", label: "Devices", href: "/dashboard/devices", icon: MonitorSmartphone },
  { id: "p-traffic", group: "Pages", label: "Traffic", href: "/dashboard/traffic", icon: Activity },
  { id: "p-topology", group: "Pages", label: "Topology", href: "/dashboard/topology", icon: Network },
  { id: "p-alerts", group: "Pages", label: "Alerts", href: "/dashboard/alerts", icon: ShieldAlert },
  { id: "p-defence", group: "Pages", label: "Defence", href: "/dashboard/defence", icon: Shield },
  { id: "p-tools", group: "Pages", label: "Diagnostics", sub: "Ping, traceroute, DNS, speed test", href: "/dashboard/tools", icon: Wrench },
  { id: "p-reports", group: "Pages", label: "Reports", href: "/dashboard/reports", icon: FileText },
  { id: "p-setup", group: "Pages", label: "Connect agent", sub: "Install on Linux, Windows or macOS", href: "/dashboard/setup", icon: DownloadCloud },
  { id: "p-settings", group: "Pages", label: "Settings", href: "/dashboard/settings", icon: Settings },
];

/** Spotlight-style ⌘K palette: jump to any page or device. */
export function CommandPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [devices, setDevices] = useState<Dev[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const show = useCallback(() => {
    setQ("");
    setSel(0);
    setOpen(true);
    fetch("/api/search")
      .then((r) => (r.ok ? r.json() : { devices: [] }))
      .then((d: { devices: Dev[] }) => setDevices(d.devices ?? []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (open) setOpen(false);
        else show();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, show);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, show);
    };
  }, [open, show]);

  const results = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const devEntries: Entry[] = devices.map((d) => ({
      id: `d-${d.id}`,
      group: "Devices",
      label: deviceLabel(d),
      sub: `${d.ip} · ${d.status === "up" ? "online" : "offline"}`,
      href: `/dashboard/devices/${d.id}`,
      device: d,
    }));
    const all = [...PAGES, ...devEntries];
    if (!needle) return [...PAGES, ...devEntries.slice(0, 6)];
    return all
      .filter((e) =>
        [e.label, e.sub, e.device?.mac, e.device?.vendor, e.device?.hostname, e.device ? KIND_ICON[deviceKind(e.device)].label : undefined].some(
          (v) => v?.toLowerCase().includes(needle),
        ),
      )
      .slice(0, 30);
  }, [q, devices]);

  const go = (e: Entry | undefined) => {
    if (!e) return;
    setOpen(false);
    router.push(e.href);
  };

  // keep the selected row in view
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  if (!open) return null;

  let lastGroup = "";
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-3 pt-[8dvh] sm:px-4 sm:pt-[12dvh]" role="dialog" aria-modal="true" aria-label="Search">
      <div className="animate-fade absolute inset-0 bg-black/30 backdrop-blur-[2px]" onClick={() => setOpen(false)} />
      <div
        className="animate-pop relative w-full max-w-xl overflow-hidden rounded-2xl border border-line bg-panel"
        style={{ boxShadow: "var(--shadow-lg)" }}
      >
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Search className="size-[18px] text-subtle" />
          <input
            ref={inputRef}
            autoFocus
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSel((s) => Math.min(results.length - 1, s + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSel((s) => Math.max(0, s - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                go(results[sel]);
              } else if (e.key === "Escape") {
                setOpen(false);
              }
            }}
            placeholder="Search pages, devices, IPs, MACs…"
            className="h-14 flex-1 bg-transparent text-[16px] outline-none placeholder:text-subtle"
          />
          <kbd className="rounded-md border border-line px-1.5 py-0.5 text-[11px] text-subtle">esc</kbd>
        </div>
        <div ref={listRef} className="max-h-[55dvh] overflow-y-auto p-2">
          {results.length === 0 ? (
            <div className="px-3 py-10 text-center text-[13px] text-muted">No results for “{q}”</div>
          ) : (
            results.map((e, i) => {
              const header = e.group !== lastGroup ? e.group : null;
              lastGroup = e.group;
              const active = i === sel;
              return (
                <div key={e.id}>
                  {header ? <div className="px-3 pt-2.5 pb-1 text-[11px] font-semibold tracking-wide text-subtle uppercase">{header}</div> : null}
                  <button
                    type="button"
                    data-idx={i}
                    onMouseMove={() => setSel(i)}
                    onClick={() => go(e)}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors ${
                      active ? "bg-accent text-white" : "hover:bg-panel-2"
                    }`}
                  >
                    {e.device ? (
                      <DeviceIcon device={e.device} size="sm" />
                    ) : e.icon ? (
                      <span className={`flex size-7 items-center justify-center rounded-lg ${active ? "bg-white/20" : "bg-panel-2"}`}>
                        <e.icon className="size-3.5" strokeWidth={2} />
                      </span>
                    ) : null}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium">{e.label}</span>
                      {e.sub ? (
                        <span className={`block truncate text-xs ${active ? "text-white/75" : "text-muted"}`}>{e.sub}</span>
                      ) : null}
                    </span>
                    {active ? <CornerDownLeft className="size-3.5 opacity-80" /> : null}
                  </button>
                </div>
              );
            })
          )}
        </div>
        <div className="flex items-center gap-4 border-t border-line px-4 py-2 text-[11px] text-subtle">
          <span><kbd className="font-sans">↑↓</kbd> navigate</span>
          <span><kbd className="font-sans">↵</kbd> open</span>
          <span className="ml-auto"><kbd className="font-sans">⌘K</kbd> toggle</span>
        </div>
      </div>
    </div>
  );
}

/** Pill-shaped trigger: "Search… ⌘K". */
export function SearchTrigger({ className = "" }: { className?: string }) {
  return (
    <button
      type="button"
      onClick={openPalette}
      className={`flex items-center gap-2 rounded-full border border-line bg-panel/70 px-3 py-1.5 text-[12.5px] text-muted transition-colors hover:text-fg ${className}`}
    >
      <Search className="size-3.5" />
      <span>Search</span>
      <kbd className="ml-4 rounded border border-line px-1 text-[10.5px] text-subtle">⌘K</kbd>
    </button>
  );
}
