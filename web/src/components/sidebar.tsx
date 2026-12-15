"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  LayoutGrid,
  MonitorSmartphone,
  Activity,
  ShieldAlert,
  Shield,
  Network,
  Wrench,
  FileText,
  Settings,
  LogOut,
  Menu,
  X,
  DownloadCloud,
  Search,
} from "lucide-react";
import { logoutAction } from "@/app/actions";
import { ThemeToggle } from "@/components/theme-toggle";
import { openPalette } from "@/components/command-palette";

type Item = { href: string; label: string; icon: typeof LayoutGrid; badge?: boolean };

const GROUPS: { title: string; items: Item[] }[] = [
  {
    title: "Monitor",
    items: [
      { href: "/dashboard", label: "Overview", icon: LayoutGrid },
      { href: "/dashboard/devices", label: "Devices", icon: MonitorSmartphone },
      { href: "/dashboard/traffic", label: "Traffic", icon: Activity },
      { href: "/dashboard/topology", label: "Topology", icon: Network },
    ],
  },
  {
    title: "Protect",
    items: [
      { href: "/dashboard/alerts", label: "Alerts", icon: ShieldAlert, badge: true },
      { href: "/dashboard/defence", label: "Defence", icon: Shield },
    ],
  },
  {
    title: "Tools",
    items: [
      { href: "/dashboard/tools", label: "Diagnostics", icon: Wrench },
      { href: "/dashboard/reports", label: "Reports", icon: FileText },
    ],
  },
];

const BOTTOM: Item[] = [
  { href: "/dashboard/setup", label: "Connect agent", icon: DownloadCloud },
  { href: "/dashboard/settings", label: "Settings", icon: Settings },
];

export function Sidebar({
  user,
  openAlerts,
}: {
  user: { name?: string | null; email?: string | null };
  openAlerts: number;
}) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const isActive = (href: string) => (href === "/dashboard" ? path === "/dashboard" : path.startsWith(href));

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const link = ({ href, label, icon: Icon, badge }: Item) => {
    const active = isActive(href);
    return (
      <Link
        key={href}
        href={href}
        onClick={() => setOpen(false)}
        className={`group flex min-h-10 items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13.5px] transition-all duration-150 lg:min-h-0 lg:py-[7px] ${
          active ? "bg-accent text-white shadow-sm" : "text-fg/80 hover:bg-panel-2 hover:text-fg"
        }`}
      >
        <Icon className={`size-[17px] ${active ? "text-white" : "text-muted group-hover:text-fg"}`} strokeWidth={1.85} />
        <span className={active ? "font-medium" : ""}>{label}</span>
        {badge && openAlerts > 0 ? (
          <span
            className={`ml-auto min-w-5 rounded-full px-1.5 py-px text-center text-[10.5px] font-semibold tabular-nums ${
              active ? "bg-white/25 text-white" : "bg-bad text-white"
            }`}
          >
            {openAlerts > 99 ? "99+" : openAlerts}
          </span>
        ) : null}
      </Link>
    );
  };

  const nav = (
    <nav className="flex flex-1 flex-col gap-5 overflow-y-auto overscroll-contain">
      {GROUPS.map((g) => (
        <div key={g.title}>
          <div className="mb-1.5 px-2.5 text-[11px] font-semibold tracking-wide text-subtle uppercase">{g.title}</div>
          <div className="flex flex-col gap-0.5">{g.items.map(link)}</div>
        </div>
      ))}
      <div className="mt-auto flex flex-col gap-0.5">{BOTTOM.map(link)}</div>
    </nav>
  );

  const initial = (user.name ?? user.email ?? "?").slice(0, 1).toUpperCase();
  const footer = (
    <div className="mt-4 space-y-3 border-t border-line pt-4">
      <ThemeToggle compact />
      <div className="flex items-center gap-2.5 px-1">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#5ac8fa] to-[#0a84ff] text-xs font-semibold text-white shadow-sm">
          {initial}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-medium">{user.name}</div>
          <div className="truncate text-[11.5px] text-subtle">{user.email}</div>
        </div>
        <form action={logoutAction}>
          <button className="btn btn-ghost size-8 px-0" title="Sign out" aria-label="Sign out">
            <LogOut className="size-4" strokeWidth={1.75} />
          </button>
        </form>
      </div>
    </div>
  );

  const brand = (
    <Link href="/dashboard" className="mb-6 flex items-center gap-2.5 px-2">
      <Logo size={26} />
      <span className="text-[15.5px] font-semibold tracking-tight">NetWatch</span>
    </Link>
  );

  return (
    <>
      {/* desktop */}
      <aside className="glass sticky top-0 hidden h-[100dvh] w-64 shrink-0 flex-col border-r border-line px-3 py-5 lg:flex">
        {brand}
        {nav}
        {footer}
      </aside>

      {/* mobile top bar */}
      <div className="glass no-print sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line px-3 sm:px-4 lg:hidden">
        <Link href="/dashboard" className="flex items-center gap-2">
          <Logo size={24} />
          <span className="font-semibold tracking-tight">NetWatch</span>
        </Link>
        <div className="flex items-center gap-0.5">
          <button type="button" className="btn btn-ghost size-11 px-0" onClick={openPalette} aria-label="Search">
            <Search className="size-[18px]" />
          </button>
          <button
            type="button"
            className="btn btn-ghost size-11 px-0"
            onClick={() => setOpen(true)}
            aria-label="Open menu"
            aria-expanded={open}
            aria-controls="mobile-nav-drawer"
          >
            <Menu className="size-5" />
          </button>
        </div>
      </div>
      {open ? (
        <div id="mobile-nav-drawer" role="dialog" aria-modal="true" aria-label="Navigation menu" className="fixed inset-0 z-40 lg:hidden">
          <div className="animate-fade absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <aside className="animate-pop absolute inset-y-2 left-2 flex w-[min(18rem,calc(100dvw-2.5rem))] flex-col rounded-2xl border border-line bg-panel px-3 py-4 shadow-2xl">
            <div className="flex items-start justify-between">
              {brand}
              <button type="button" className="btn btn-ghost -mt-1 -mr-1 size-11 px-0" onClick={() => setOpen(false)} aria-label="Close menu">
                <X className="size-4" />
              </button>
            </div>
            {nav}
            {footer}
          </aside>
        </div>
      ) : null}
    </>
  );
}

/** App-icon style logo: a rounded gradient square with radar arcs. */
export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <defs>
        <linearGradient id="nw-logo-g" x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
          <stop stopColor="#5ac8fa" />
          <stop offset="1" stopColor="#0a63ff" />
        </linearGradient>
      </defs>
      <rect width="24" height="24" rx="6.5" fill="url(#nw-logo-g)" />
      <circle cx="12" cy="12" r="2.1" fill="#fff" />
      <path d="M8.1 15.9a5.5 5.5 0 0 1 0-7.8M15.9 8.1a5.5 5.5 0 0 1 0 7.8" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M5.6 18.4a9 9 0 0 1 0-12.8M18.4 5.6a9 9 0 0 1 0 12.8" stroke="#fff" strokeOpacity=".55" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
