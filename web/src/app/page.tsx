import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Boxes,
  Gauge,
  Network,
  ScanLine,
  ShieldCheck,
  Terminal,
  Wifi,
} from "lucide-react";
import { auth } from "@/auth";
import { Logo } from "@/components/sidebar";

export const metadata = {
  title: "NetWatch — see and defend your network",
  description:
    "A web dashboard that discovers every device on your network, measures latency and bandwidth, scans ports and detects attacks in real time.",
};

const FEATURES = [
  { icon: Boxes, title: "Device discovery", desc: "Every device on the network with IP, MAC, vendor and hostname — online or offline, with uptime history." },
  { icon: Gauge, title: "Latency & loss", desc: "Min, average and max round-trip time, jitter and packet loss to each device, the gateway and the internet." },
  { icon: ScanLine, title: "Port scanning", desc: "Open TCP ports per device, with risky ones (Telnet, FTP, SMB, RDP) flagged and explained." },
  { icon: Activity, title: "Bandwidth & traffic", desc: "Throughput over time, the devices using the most data, and a live protocol breakdown." },
  { icon: ShieldCheck, title: "Attack detection", desc: "ARP spoofing, port scans, SYN and ICMP floods, rogue DHCP and unknown devices — caught and alerted." },
  { icon: Network, title: "Defence & topology", desc: "Block attackers with one click, pin the gateway's ARP, and see the whole network as a live map." },
];

const STEPS = [
  { icon: Terminal, title: "Run one command", desc: "Paste a single line into a terminal on any Linux machine on your network. The agent installs and starts itself." },
  { icon: Wifi, title: "It scans your LAN", desc: "The agent discovers devices, measures performance and watches for attacks — then streams the results here securely." },
  { icon: Gauge, title: "Watch it live", desc: "Open the dashboard from any browser: devices, charts, alerts and defence controls, updating in real time." },
];

export default async function Landing() {
  const session = await auth();
  return (
    <div className="min-h-screen">
      {/* Nav */}
      <header className="sticky top-0 z-20 border-b border-line/70 bg-bg/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Logo />
            <span className="text-[15px] font-semibold tracking-tight">NetWatch</span>
          </div>
          <nav className="flex items-center gap-2">
            {session?.user ? (
              <Link href="/dashboard" className="btn btn-primary">Open dashboard <ArrowRight className="size-3.5" /></Link>
            ) : (
              <>
                <Link href="/login" className="btn btn-ghost">Sign in</Link>
                <Link href="/signup" className="btn btn-primary">Get started</Link>
              </>
            )}
          </nav>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60%_50%_at_50%_0%,var(--accent-soft),transparent)]" />
        <div className="mx-auto max-w-3xl px-5 pt-20 pb-14 text-center sm:pt-28">
          <span className="pill bg-panel text-muted ring-1 ring-line">Computer Networks · live monitoring & defence</span>
          <h1 className="mt-5 text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
            See every device. Measure everything. Stop attacks.
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-[15px] leading-relaxed text-muted text-balance sm:text-base">
            NetWatch turns a local network into one clear dashboard — discovery, latency, bandwidth, open ports and
            real-time attack detection, with one-click defence.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link href={session?.user ? "/dashboard" : "/signup"} className="btn btn-primary px-5 py-2.5 text-sm">
              {session?.user ? "Open dashboard" : "Create a free account"} <ArrowRight className="size-4" />
            </Link>
            <Link href="/login" className="btn px-5 py-2.5 text-sm">I already have an account</Link>
          </div>
          <p className="mt-4 text-xs text-subtle">No install to try — sign up and explore. Connect an agent when you’re ready.</p>
        </div>

        {/* Preview strip */}
        <div className="mx-auto max-w-5xl px-5 pb-16">
          <div className="card overflow-hidden p-2 shadow-sm">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                ["Devices online", "27 / 29", "text-fg"],
                ["Gateway latency", "2.1 ms", "text-fg"],
                ["Open alerts", "0", "text-ok"],
                ["Download", "48 Mbps", "text-fg"],
              ].map(([k, v, c]) => (
                <div key={k} className="rounded-lg bg-panel-2/60 px-4 py-4 text-left">
                  <div className="text-[11px] text-muted">{k}</div>
                  <div className={`mt-1.5 text-xl font-semibold tabular-nums ${c}`}>{v}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="mx-auto max-w-6xl px-5 py-16">
        <div className="mx-auto mb-10 max-w-xl text-center">
          <h2 className="text-2xl font-semibold tracking-tight">Everything in one dashboard</h2>
          <p className="mt-2 text-[15px] text-muted">The tools of Nmap, ping and a packet sniffer — combined, with history and alerts.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="card p-5">
              <div className="flex size-9 items-center justify-center rounded-lg bg-accent-soft text-accent">
                <f.icon className="size-4.5" strokeWidth={1.75} />
              </div>
              <h3 className="mt-3.5 text-[15px] font-medium">{f.title}</h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section className="border-y border-line bg-panel/50">
        <div className="mx-auto max-w-5xl px-5 py-16">
          <div className="mx-auto mb-10 max-w-xl text-center">
            <h2 className="text-2xl font-semibold tracking-tight">Up and running in a minute</h2>
            <p className="mt-2 text-[15px] text-muted">A website can’t reach inside your LAN, so a tiny agent does the scanning and streams results here.</p>
          </div>
          <div className="grid gap-6 sm:grid-cols-3">
            {STEPS.map((s, i) => (
              <div key={s.title} className="relative">
                <div className="flex size-10 items-center justify-center rounded-xl bg-fg text-bg">
                  <s.icon className="size-5" strokeWidth={1.75} />
                </div>
                <div className="mt-4 text-xs font-semibold text-subtle tabular-nums">STEP {i + 1}</div>
                <h3 className="mt-1 text-[15px] font-medium">{s.title}</h3>
                <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{s.desc}</p>
              </div>
            ))}
          </div>
          <div className="mt-10 overflow-x-auto rounded-xl border border-line bg-[#0b0b0d] p-4 font-mono text-[12.5px] text-[#d6d6dc]">
            <span className="text-[#6c6c78]">$</span> curl -fsSL <span className="text-[#5b8cff]">https://netwatch-beige.vercel.app/install.sh</span> | NETWATCH_API_KEY=<span className="text-[#2dd4bf]">&lt;your-key&gt;</span> bash
          </div>
          <p className="mt-2 text-center text-xs text-subtle">You’ll find your personal command on the dashboard after you sign in.</p>
        </div>
      </section>

      {/* CTA */}
      <section className="mx-auto max-w-3xl px-5 py-20 text-center">
        <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Ready to watch your network?</h2>
        <p className="mx-auto mt-3 max-w-md text-[15px] text-muted">Create an account, open the dashboard, and connect your network whenever you like.</p>
        <div className="mt-7 flex justify-center">
          <Link href={session?.user ? "/dashboard" : "/signup"} className="btn btn-primary px-6 py-2.5 text-sm">
            {session?.user ? "Open dashboard" : "Get started — it’s free"} <ArrowRight className="size-4" />
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-5 py-6 text-xs text-muted sm:flex-row">
          <div className="flex items-center gap-2">
            <Logo />
            <span>NetWatch · CN Lab · Group 10 · FAST NUCES Peshawar</span>
          </div>
          <a href="https://github.com/ArifAli8866/NetWatch" className="inline-flex items-center gap-1.5 hover:text-fg">
            <Boxes className="size-3.5" /> Source
          </a>
        </div>
      </footer>
    </div>
  );
}
