"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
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
} from "lucide-react";
import { logoutAction } from "@/app/actions";

const NAV = [
  { href: "/dashboard", label: "Overview", icon: LayoutGrid },
  { href: "/dashboard/devices", label: "Devices", icon: MonitorSmartphone },
  { href: "/dashboard/traffic", label: "Traffic", icon: Activity },
  { href: "/dashboard/alerts", label: "Alerts", icon: ShieldAlert, badge: true },
  { href: "/dashboard/defence", label: "Defence", icon: Shield },
  { href: "/dashboard/topology", label: "Topology", icon: Network },
  { href: "/dashboard/tools", label: "Tools", icon: Wrench },
  { href: "/dashboard/reports", label: "Reports", icon: FileText },
  { href: "/dashboard/setup", label: "Connect agent", icon: DownloadCloud },
  { href: "/dashboard/settings", label: "Settings", icon: Settings },
];

export function Sidebar({
  user,
  openAlerts,
}: {
  user: { name?: string | null; email?: string | null; role: string };
  openAlerts: number;
}) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const isActive = (href: string) => (href === "/dashboard" ? path === "/dashboard" : path.startsWith(href));

  const nav = (
    <nav className="flex flex-1 flex-col gap-0.5">
      {NAV.map(({ href, label, icon: Icon, badge }) => (
        <Link
          key={href}
          href={href}
          onClick={() => setOpen(false)}
          className={`flex items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-[13.5px] transition-colors ${
            isActive(href) ? "bg-panel-2 font-medium text-fg" : "text-muted hover:bg-panel-2/60 hover:text-fg"
          }`}
        >
          <Icon className="size-4" strokeWidth={1.75} />
          {label}
          {badge && openAlerts > 0 ? (
            <span className="ml-auto rounded-full bg-bad px-1.5 py-px text-[10.5px] font-semibold text-white tabular-nums">
              {openAlerts > 99 ? "99+" : openAlerts}
            </span>
          ) : null}
        </Link>
      ))}
    </nav>
  );

  const footer = (
    <div className="mt-4 border-t border-line pt-4">
      <div className="flex items-center gap-2.5 px-1">
        <div className="flex size-8 items-center justify-center rounded-full bg-panel-2 text-xs font-semibold uppercase">
          {(user.name ?? user.email ?? "?").slice(0, 1)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-medium">{user.name}</div>
          <div className="truncate text-xs text-subtle capitalize">{user.role}</div>
        </div>
        <form action={logoutAction}>
          <button className="btn btn-ghost px-2" title="Sign out">
            <LogOut className="size-4" strokeWidth={1.75} />
          </button>
        </form>
      </div>
    </div>
  );

  const brand = (
    <Link href="/dashboard" className="mb-6 flex items-center gap-2 px-2">
      <Logo />
      <span className="text-[15px] font-semibold tracking-tight">NetWatch</span>
    </Link>
  );

  return (
    <>
      {/* desktop */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-line bg-panel px-3 py-5 lg:flex">
        {brand}
        {nav}
        {footer}
      </aside>
      {/* mobile top bar */}
      <div className="no-print sticky top-0 z-30 flex items-center justify-between border-b border-line bg-panel px-4 py-3 lg:hidden">
        <Link href="/dashboard" className="flex items-center gap-2">
          <Logo />
          <span className="font-semibold tracking-tight">NetWatch</span>
        </Link>
        <button className="btn btn-ghost px-2" onClick={() => setOpen(true)} aria-label="Open menu">
          <Menu className="size-5" />
        </button>
      </div>
      {open ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/30" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-64 flex-col bg-panel px-3 py-5 shadow-xl">
            <div className="flex items-start justify-between">
              {brand}
              <button className="btn btn-ghost px-2" onClick={() => setOpen(false)} aria-label="Close menu">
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

export function Logo() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect width="24" height="24" rx="6" fill="var(--fg)" />
      <circle cx="12" cy="12" r="2.2" fill="var(--bg)" />
      <path d="M7.5 16.5a6.4 6.4 0 0 1 0-9M16.5 7.5a6.4 6.4 0 0 1 0 9" stroke="var(--bg)" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
