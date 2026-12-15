"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  Menu,
  Radar,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  X,
} from "lucide-react";
import { Logo } from "@/components/sidebar";

const NAV_LINKS = [
  { href: "#showcase", label: "Showcase" },
  { href: "#features", label: "Features" },
  { href: "#how", label: "Setup" },
  { href: "#platforms", label: "Platforms" },
  { href: "#faq", label: "FAQ" },
] as const;

/** Signature top-docked notch navigation bar inspired by macOS hardware. */
export function NotchNavbar({ signedIn }: { signedIn: boolean }) {
  const [open, setOpen] = useState(false);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        menuBtnRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-40 flex flex-col items-center px-3 sm:px-6">
      <div className="pointer-events-auto relative w-full max-w-[390px] sm:w-auto sm:max-w-none">
        {/* Concave outer corner fillets that blend the black notch into the top viewport edge */}
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          className="pointer-events-none absolute top-0 -left-[19px] hidden size-5 sm:block"
        >
          <path d="M0 0 H20 V20 A20 20 0 0 0 0 0 Z" fill="#050507" />
        </svg>
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          className="pointer-events-none absolute top-0 -right-[19px] hidden size-5 sm:block"
        >
          <path d="M20 0 H0 V20 A20 20 0 0 1 20 0 Z" fill="#050507" />
        </svg>

        <header className="relative flex items-center justify-between gap-4 rounded-b-[20px] border-x border-b border-white/10 bg-[#050507] px-4 py-2 text-white shadow-[0_14px_38px_-8px_rgba(0,0,0,0.48)] sm:gap-7 sm:px-5 sm:py-2.5">
          <Link
            href="#hero"
            onClick={() => setOpen(false)}
            className="flex shrink-0 items-center gap-2.5 rounded-lg py-0.5 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#389bff]"
          >
            <Logo size={24} />
            <span className="text-[14.5px] font-semibold tracking-tight text-white">NetWatch</span>
          </Link>

          <nav aria-label="Primary" className="hidden items-center gap-5 md:flex">
            {NAV_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="rounded-md px-1 py-1 text-[13px] font-medium whitespace-nowrap text-white/75 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#389bff]"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            {signedIn ? (
              <Link
                href="/dashboard"
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#006fff] px-3.5 text-[12.5px] font-medium whitespace-nowrap text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] transition-all hover:bg-[#1980ff] active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                Dashboard <ArrowRight className="size-3.5" strokeWidth={2} />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="hidden h-8 items-center rounded-full px-3 text-[12.5px] font-medium whitespace-nowrap text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#389bff] sm:inline-flex"
                >
                  Sign in
                </Link>
                <Link
                  href="/signup"
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#006fff] px-3.5 text-[12.5px] font-medium whitespace-nowrap text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] transition-all hover:bg-[#1980ff] active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  Get started
                </Link>
              </>
            )}

            <button
              ref={menuBtnRef}
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              aria-controls={menuId}
              aria-label={open ? "Close navigation menu" : "Open navigation menu"}
              className="inline-flex size-9 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#389bff] md:hidden"
            >
              {open ? <X className="size-4.5" strokeWidth={2} /> : <Menu className="size-4.5" strokeWidth={2} />}
            </button>
          </div>
        </header>

        {/* Mobile navigation sheet attached cleanly beneath the notch */}
        {open ? (
          <nav
            id={menuId}
            aria-label="Mobile Navigation"
            className="animate-pop mt-2 rounded-2xl border border-white/12 bg-[#09090d]/95 p-3 text-white shadow-2xl backdrop-blur-xl md:hidden"
          >
            <div className="grid gap-1">
              {NAV_LINKS.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setOpen(false)}
                  className="flex min-h-11 items-center justify-between rounded-xl px-3.5 text-[14px] font-medium text-white/85 transition-colors hover:bg-white/10 hover:text-white"
                >
                  <span>{item.label}</span>
                  <ArrowRight className="size-3.5 text-white/40" />
                </a>
              ))}
            </div>
            {!signedIn ? (
              <div className="mt-2 grid grid-cols-2 gap-2 border-t border-white/10 pt-3">
                <Link
                  href="/login"
                  onClick={() => setOpen(false)}
                  className="flex min-h-11 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-[13.5px] font-medium text-white transition-colors hover:bg-white/10"
                >
                  Sign in
                </Link>
                <Link
                  href="/signup"
                  onClick={() => setOpen(false)}
                  className="flex min-h-11 items-center justify-center rounded-xl bg-[#006fff] text-[13.5px] font-medium text-white transition-colors hover:bg-[#1980ff]"
                >
                  Get started
                </Link>
              </div>
            ) : null}
          </nav>
        ) : null}
      </div>
    </div>
  );
}

type ShowcaseId = "discovery" | "detection" | "ports" | "defence";

const SHOWCASE_TABS: {
  id: ShowcaseId;
  label: string;
  title: string;
  summary: string;
  highlights: string[];
}[] = [
  {
    id: "discovery",
    label: "Device Discovery",
    title: "Every device resolved automatically — even without router DNS.",
    summary:
      "The agent sweeps Layer-2 ARP frames or ICMP neighbors, resolves OUI vendors locally, and falls back through reverse DNS, unicast mDNS (UDP 5353), and NetBIOS (UDP 137) so phones, laptops, printers, and IoT gear get real names.",
    highlights: ["Two-miss anti-flap tracking", "Normalised lowercase MAC keys", "Instant offline fallback cleanly"],
  },
  {
    id: "detection",
    label: "Attack Detection",
    title: "Live packet rules spot spoofing, floods, and rogue DHCP.",
    summary:
      "Passive sniffing flags gateway MAC changes, single MACs claiming multiple IPs, half-open SYN floods, ICMP floods, rapid port sweeps, and unauthorized DHCP offers or ACKs while excluding trusted admin hosts.",
    highlights: ["Severity-ranked alert feed", "Filterable by status, type & text", "Email & webhook alerts"],
  },
  {
    id: "ports",
    label: "Port & Banner Scan",
    title: "Pure-Python TCP & UDP probing works cleanly on every OS.",
    summary:
      "No third-party scanner needed: connect scans grab real SSH/HTTP banners while UDP probes validate live DNS, NTP, NetBIOS, SSDP, and mDNS replies. Exposed services like Telnet, SMB, or RDP trigger instant warnings.",
    highlights: ["Banner grabbing up to 60 chars", "UDP service reply validation", "Optional Nmap XML enrichment"],
  },
  {
    id: "defence",
    label: "One-Click Defence",
    title: "Enforce firewall blocks and gateway ARP pinning remotely.",
    summary:
      "Queue a block from your browser and the agent enforces Linux iptables rules (IP + MAC) or Windows Defender Firewall rules within seconds. Gateway ARP pinning locks the router mapping on Linux to block spoofing.",
    highlights: ["Atomic SKIP LOCKED command queue", "Self & gateway safety guards", "Full audit history log"],
  },
];

/** Accessible interactive product-showcase tabs for the landing page. */
export function ShowcaseTabs() {
  const [active, setActive] = useState<ShowcaseId>("discovery");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const baseId = useId();
  const current = SHOWCASE_TABS.find((t) => t.id === active) ?? SHOWCASE_TABS[0];

  const handleKeyDown = (idx: number, e: React.KeyboardEvent<HTMLButtonElement>) => {
    let next = idx;
    if (e.key === "ArrowRight") next = (idx + 1) % SHOWCASE_TABS.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + SHOWCASE_TABS.length) % SHOWCASE_TABS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = SHOWCASE_TABS.length - 1;
    else return;
    e.preventDefault();
    setActive(SHOWCASE_TABS[next].id);
    tabRefs.current[next]?.focus();
  };

  return (
    <div className="mt-10">
      {/* Single-row scrollable pill strip (never wraps into ragged multi-line rows) */}
      <div className="flex justify-center">
        <div
          role="tablist"
          aria-label="NetWatch modules"
          className="inline-flex max-w-full items-center gap-1.5 overflow-x-auto rounded-full border border-line bg-panel-2/75 p-1.5 backdrop-blur"
        >
          {SHOWCASE_TABS.map((tab, idx) => {
            const selected = tab.id === active;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                id={`${baseId}-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActive(tab.id)}
                onKeyDown={(e) => handleKeyDown(idx, e)}
                className={`relative shrink-0 cursor-pointer rounded-full px-4 py-2 text-[13px] font-medium whitespace-nowrap transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  selected
                    ? "bg-panel text-fg shadow-sm ring-1 ring-line after:absolute after:inset-x-4 after:bottom-1 after:h-0.5 after:rounded-full after:bg-accent"
                    : "text-muted hover:text-fg"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive panel preview */}
      <div
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-${current.id}`}
        tabIndex={0}
        className="mt-6 rounded-[28px] border border-line bg-panel p-6 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.08)] sm:p-9"
      >
        <div className="grid items-center gap-8 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1 text-[11.5px] font-semibold text-accent">
              {current.label}
            </span>
            <h3 className="mt-4 text-[24px] leading-tight font-semibold tracking-[-0.025em] sm:text-[28px]">
              {current.title}
            </h3>
            <p className="mt-3 text-[14.5px] leading-relaxed text-muted">{current.summary}</p>
            <ul className="mt-5 space-y-2">
              {current.highlights.map((h) => (
                <li key={h} className="flex items-center gap-2.5 text-[13.5px] text-fg/90">
                  <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-ok-soft text-ok">
                    <Check className="size-3" strokeWidth={2.4} />
                  </span>
                  <span>{h}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="lg:col-span-7">
            <ShowcaseVisual kind={current.id} />
          </div>
        </div>
      </div>
    </div>
  );
}

function ShowcaseVisual({ kind }: { kind: ShowcaseId }) {
  if (kind === "discovery") {
    const rows = [
      { ip: "192.168.1.1", name: "gateway.lan", vendor: "TP-Link Technologies", src: "Gateway", rtt: "1.1 ms", ok: true },
      { ip: "192.168.1.18", name: "Farhans-iPhone", vendor: "Apple", src: "mDNS · 5353", rtt: "4.8 ms", ok: true },
      { ip: "192.168.1.24", name: "WORKSTATION-PC", vendor: "Realtek Semiconductor", src: "NetBIOS · 137", rtt: "0.7 ms", ok: true },
      { ip: "192.168.1.41", name: "esp32-sensor", vendor: "Espressif", src: "Held · 1/2 sweeps", rtt: "12.4 ms", ok: false },
    ];
    return (
      <div className="overflow-hidden rounded-2xl border border-line bg-bg">
        <div className="flex items-center justify-between border-b border-line bg-panel-2/60 px-4 py-2.5 text-[12px] text-muted">
          <span className="flex items-center gap-2 font-medium text-fg">
            <Radar className="size-3.5 text-accent" /> Live Inventory · 192.168.1.0/24
          </span>
          <span className="font-mono text-[11px]">4 of 4 online</span>
        </div>
        <div className="divide-y divide-line">
          {rows.map((r) => (
            <div key={r.ip} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[12.5px]">
              <div className="min-w-0">
                <div className="flex items-center gap-2 font-medium text-fg">
                  <span className={`size-2 rounded-full ${r.ok ? "bg-ok" : "bg-warn"}`} />
                  <span className="truncate">{r.name}</span>
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-muted">
                  {r.ip} · {r.vendor}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-panel-2 px-2.5 py-0.5 text-[11px] text-muted">{r.src}</span>
                <span className="w-14 text-right font-mono text-[11.5px] text-fg">{r.rtt}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (kind === "detection") {
    const alerts = [
      { type: "ARP Spoofing", sev: "Critical", detail: "192.168.1.1 MAC changed -> aa:bb:cc:11:22:33", tone: "bg-bad-soft text-bad", age: "Just now" },
      { type: "Port Scan", sev: "High", detail: "192.168.1.66 probed 24 TCP ports within 10s", tone: "bg-bad-soft text-bad", age: "2m ago" },
      { type: "Rogue DHCP", sev: "High", detail: "Unexpected DHCPOFFER from 192.168.1.91", tone: "bg-warn-soft text-warn", age: "9m ago" },
      { type: "New Device", sev: "Medium", detail: "Unknown host 192.168.1.73 joined outside baseline", tone: "bg-accent-soft text-accent", age: "18m ago" },
    ];
    return (
      <div className="overflow-hidden rounded-2xl border border-line bg-bg">
        <div className="flex items-center justify-between border-b border-line bg-panel-2/60 px-4 py-2.5 text-[12px] text-muted">
          <span className="flex items-center gap-2 font-medium text-fg">
            <ShieldAlert className="size-3.5 text-bad" /> Packet Guard Stream
          </span>
          <span className="rounded-full bg-ok-soft px-2 py-0.5 text-[11px] font-medium text-ok">Trusted hosts excluded</span>
        </div>
        <div className="divide-y divide-line">
          {alerts.map((a) => (
            <div key={a.type} className="flex items-start justify-between gap-3 px-4 py-3 text-[12.5px]">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${a.tone}`}>{a.sev}</span>
                  <span className="font-semibold text-fg">{a.type}</span>
                </div>
                <p className="mt-1 truncate font-mono text-[11.5px] text-muted">{a.detail}</p>
              </div>
              <span className="shrink-0 text-[11px] text-subtle">{a.age}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (kind === "ports") {
    const ports = [
      { port: "22/tcp", svc: "ssh · OpenSSH_9.6p1 Ubuntu", risky: false },
      { port: "445/tcp", svc: "microsoft-ds · Exposed file share", risky: true },
      { port: "3389/tcp", svc: "ms-wbt-server · RDP exposed on LAN", risky: true },
      { port: "5353/udp", svc: "mdns · Apple Bonjour responder", risky: false },
      { port: "1900/udp", svc: "ssdp · Linux/6.1 UPnP/1.0 MiniUPnPd", risky: false },
    ];
    return (
      <div className="overflow-hidden rounded-2xl border border-line bg-bg">
        <div className="flex items-center justify-between border-b border-line bg-panel-2/60 px-4 py-2.5 text-[12px] text-muted">
          <span className="flex items-center gap-2 font-medium text-fg">
            <ScanLine className="size-3.5 text-warn" /> Port & Service Scan · 192.168.1.24
          </span>
          <span className="font-mono text-[11px]">TCP + UDP Probes</span>
        </div>
        <div className="divide-y divide-line">
          {ports.map((p) => (
            <div key={p.port} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[12.5px]">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-20 shrink-0 font-mono font-semibold text-fg">{p.port}</span>
                <span className="truncate font-mono text-[11.5px] text-muted">{p.svc}</span>
              </div>
              <span
                className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${
                  p.risky ? "bg-bad-soft text-bad" : "bg-ok-soft text-ok"
                }`}
              >
                {p.risky ? "Risky" : "Open"}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-bg">
      <div className="flex items-center justify-between border-b border-line bg-panel-2/60 px-4 py-2.5 text-[12px] text-muted">
        <span className="flex items-center gap-2 font-medium text-fg">
          <ShieldCheck className="size-3.5 text-ok" /> Active Firewall & ARP Defence
        </span>
        <span className="font-mono text-[11px]">Linux iptables · Windows Netsh</span>
      </div>
      <div className="space-y-3 p-4 text-[12.5px]">
        <div className="flex items-center justify-between rounded-xl border border-line bg-panel p-3">
          <div>
            <div className="font-semibold text-fg">Blocked IP · 192.168.1.66</div>
            <div className="mt-0.5 font-mono text-[11px] text-muted">
              iptables DROP src IP + MAC + outbound forward rule applied
            </div>
          </div>
          <span className="rounded-full bg-bad-soft px-2.5 py-0.5 text-[11px] font-semibold text-bad">Blocked</span>
        </div>
        <div className="flex items-center justify-between rounded-xl border border-line bg-panel p-3">
          <div>
            <div className="font-semibold text-fg">Gateway ARP Pinning · 192.168.1.1</div>
            <div className="mt-0.5 font-mono text-[11px] text-muted">
              Static neighbour entry locked (c0:56:27:8a:14:90)
            </div>
          </div>
          <span className="rounded-full bg-ok-soft px-2.5 py-0.5 text-[11px] font-semibold text-ok">Protected</span>
        </div>
        <div className="flex items-center justify-between rounded-xl border border-line bg-panel p-3">
          <div>
            <div className="font-semibold text-fg">Diagnostics · Traceroute & DNS</div>
            <div className="mt-0.5 font-mono text-[11px] text-muted">Executed by LAN agent · 3 hops · 9.4 ms</div>
          </div>
          <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-accent">Done</span>
        </div>
      </div>
    </div>
  );
}

const INSTALL_SNIPPETS = {
  unix: {
    label: "Linux / macOS",
    cmd: "curl -fsSL https://netwatch-beige.vercel.app/install.sh | NETWATCH_API_KEY=<your-key> bash",
    log: [
      "› Downloading the NetWatch agent archive…",
      "› Setting up Python .venv (scapy, psutil)…",
      "› sweep: 27 devices up (mDNS + OUI vendors resolved)",
    ],
  },
  win: {
    label: "Windows PowerShell",
    cmd: "$env:NETWATCH_API_KEY='<your-key>'; irm https://netwatch-beige.vercel.app/install.ps1 | iex",
    log: [
      "› Installing NetWatch agent into %USERPROFILE%\\netwatch-agent…",
      "› Starting built-in Python port scanner & ping/ARP monitor…",
      "› sweep: 27 devices up (Administrator mode enables firewall rules)",
    ],
  },
} as const;

/** OS-switching terminal command preview with copy action. */
export function InstallTerminal() {
  const [os, setOs] = useState<"unix" | "win">("unix");
  const [copied, setCopied] = useState(false);
  const current = INSTALL_SNIPPETS[os];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(current.cmd);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="mt-8 overflow-hidden rounded-[22px] border border-white/10 bg-[#0b0d12] text-left shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            <span className="size-2.5 rounded-full bg-[#ff5f57]" />
            <span className="size-2.5 rounded-full bg-[#febc2e]" />
            <span className="size-2.5 rounded-full bg-[#28c840]" />
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-white/55">
            <Terminal className="size-3.5" /> Agent installer
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {(["unix", "win"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setOs(k)}
              className={`cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                os === k ? "bg-white/15 text-white" : "text-white/50 hover:text-white/85"
              }`}
            >
              {INSTALL_SNIPPETS[k].label}
            </button>
          ))}
          <button
            type="button"
            onClick={handleCopy}
            className="ml-1 inline-flex cursor-pointer items-center gap-1 rounded-full border border-white/12 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-white/80 transition-colors hover:bg-white/12"
          >
            {copied ? <Check className="size-3 text-[#30d158]" /> : <Copy className="size-3" />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>

      <div className="overflow-x-auto p-5 font-mono text-[13px] leading-relaxed text-[#e2e4ec]">
        <div className="whitespace-nowrap">
          <span className="text-[#64748b]">{os === "unix" ? "$ " : "PS> "}</span>
          <span className="text-[#7dd3fc]">{current.cmd}</span>
        </div>
        {current.log.map((line, i) => (
          <div key={line} className={`mt-1.5 ${i === current.log.length - 1 ? "text-[#34d399]" : "text-[#94a3b8]"}`}>
            {line}
          </div>
        ))}
      </div>
    </div>
  );
}

const FAQS = [
  {
    q: "Why does NetWatch need a small Python agent inside my LAN?",
    a: "A website hosted on Vercel cannot send Layer-2 ARP frames or ping private 192.168.x.x / 10.x.x.x addresses inside your router. The lightweight Python agent runs on any machine inside your LAN and securely streams signed telemetry over HTTPS.",
  },
  {
    q: "Do I need Nmap or root access to use NetWatch?",
    a: "No. Core monitoring — ICMP sweeps, latency, jitter, packet loss, pure-Python TCP/UDP port scanning, mDNS/NetBIOS hostname lookups, and bandwidth tracking — runs without Nmap or root. Running with sudo on Linux unlocks raw ARP sweeps, packet-sniffing attack rules, iptables blocking, and static ARP pinning; running PowerShell as Administrator on Windows unlocks Windows Firewall blocking.",
  },
  {
    q: "Can other users see my devices or block my network?",
    a: "Never. Every signed-up account gets an isolated workspace and a personal HMAC-SHA256 agent key (<keyId>.<secret>). All database reads, CSV exports, and firewall commands are strictly scoped to the authenticated user workspace.",
  },
  {
    q: "Can I run the entire dashboard locally without cloud accounts?",
    a: "Yes. Leaving DATABASE_URL empty starts Next.js against an embedded PostgreSQL database (PGlite) stored locally in web/.data/pglite and creates tables on first boot. You can also test immediately using the built-in virtual LAN simulator (python3 netwatch_agent.py --simulate --backfill 24).",
  },
  {
    q: "How does NetWatch prevent devices from flapping offline on Wi-Fi?",
    a: "Mobile phones often skip a single sweep in power-saving mode. Both the agent PresenceTracker and server sweep evaluation wait for two consecutive missed sweeps before marking an online device as down.",
  },
  {
    q: "How is database growth kept small on free cloud tiers?",
    a: "Raw latency and bandwidth samples older than 24 hours are merged into hourly rollup rows, and old status checks, protocol samples, completed actions, and resolved alerts are trimmed automatically via scheduled cron and live ingest checks.",
  },
] as const;

/** Accessible button-driven accordion (avoids inconsistent details/summary announcements). */
export function FaqAccordion() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);
  const baseId = useId();

  return (
    <div className="mx-auto mt-10 max-w-3xl divide-y divide-line overflow-hidden rounded-[26px] border border-line bg-panel shadow-[0_14px_40px_-24px_rgba(0,0,0,0.08)]">
      {FAQS.map((item, idx) => {
        const isOpen = openIndex === idx;
        const panelId = `${baseId}-faq-panel-${idx}`;
        return (
          <div key={item.q}>
            <button
              type="button"
              aria-expanded={isOpen}
              aria-controls={panelId}
              onClick={() => setOpenIndex(isOpen ? null : idx)}
              className="flex w-full cursor-pointer items-center justify-between gap-4 px-6 py-4.5 text-left text-[15px] font-medium text-fg transition-colors hover:bg-panel-2/45 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
            >
              <span>{item.q}</span>
              <ChevronDown
                className={`size-4.5 shrink-0 text-muted transition-transform duration-200 ${isOpen ? "rotate-180 text-accent" : ""}`}
                aria-hidden="true"
              />
            </button>
            <div
              id={panelId}
              hidden={!isOpen}
              className="px-6 pb-5 text-[14px] leading-relaxed text-muted"
            >
              {item.a}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Tiny live indicator used in the hero glass card header. */
export function LivePulsePill() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
      <Activity className="size-3" strokeWidth={2} /> Live telemetry · 5s tick
    </span>
  );
}
