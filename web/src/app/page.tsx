import Link from "next/link";
import type { ReactNode } from "react";
import {
  Activity,
  ArrowRight,
  Boxes,
  Gauge,
  Laptop,
  Monitor,
  Apple,
  Network,
  ScanLine,
  ShieldCheck,
  Terminal,
  Zap,
  Lock,
  Bell,
} from "lucide-react";
import { auth } from "@/auth";
import { Logo } from "@/components/sidebar";
import { ThemeToggle } from "@/components/theme-toggle";

export const metadata = {
  title: "NetWatch — see and defend your network",
  description:
    "A beautiful web dashboard that discovers every device on your network, measures latency and bandwidth, scans ports and detects attacks in real time.",
};

export default async function Landing() {
  const session = await auth();
  const primaryHref = session?.user ? "/dashboard" : "/signup";

  return (
    <div className="min-h-screen overflow-x-hidden">
      {/* Nav */}
      <header className="glass sticky top-0 z-30 border-b border-line/60">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3">
          <Link href="/" className="flex items-center gap-2.5">
            <Logo size={26} />
            <span className="text-[15.5px] font-semibold tracking-tight">NetWatch</span>
          </Link>
          <nav className="hidden items-center gap-7 text-[13px] text-muted md:flex">
            <a href="#features" className="hover:text-fg">Features</a>
            <a href="#how" className="hover:text-fg">How it works</a>
            <a href="#platforms" className="hover:text-fg">Platforms</a>
          </nav>
          <div className="flex items-center gap-2">
            {session?.user ? (
              <Link href="/dashboard" className="btn btn-primary">
                Open dashboard <ArrowRight className="size-3.5" />
              </Link>
            ) : (
              <>
                <Link href="/login" className="btn btn-ghost">Sign in</Link>
                <Link href="/signup" className="btn btn-primary">Get started</Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative">
        <div className="pointer-events-none absolute inset-x-0 -top-40 -z-10 flex justify-center">
          <div className="h-[520px] w-[900px] rounded-full bg-[radial-gradient(closest-side,rgba(10,132,255,0.18),transparent)] blur-2xl" />
        </div>
        <div className="mx-auto max-w-4xl px-5 pt-20 pb-12 text-center sm:pt-28">
          <Link
            href={primaryHref}
            className="animate-rise inline-flex items-center gap-2 rounded-full border border-line bg-panel/70 px-3.5 py-1.5 text-[12.5px] text-muted shadow-sm backdrop-blur hover:text-fg"
          >
            <span className="flex size-1.5 rounded-full bg-ok" />
            Now on Linux, Windows and macOS
            <ArrowRight className="size-3" />
          </Link>
          <h1 className="animate-rise mt-6 text-[44px] leading-[1.05] font-semibold tracking-[-0.035em] text-balance sm:text-[68px]">
            See every device.
            <br />
            <span className="bg-gradient-to-r from-[#0a84ff] via-[#5e5ce6] to-[#bf5af2] bg-clip-text text-transparent">
              Stop every attack.
            </span>
          </h1>
          <p
            className="animate-rise mx-auto mt-6 max-w-2xl text-[17px] leading-relaxed text-muted text-balance sm:text-[19px]"
            style={{ animationDelay: "80ms" }}
          >
            NetWatch turns your local network into one beautiful, live dashboard — discovery, latency, bandwidth, open
            ports and real-time attack detection, with one-click defence.
          </p>
          <div
            className="animate-rise mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row"
            style={{ animationDelay: "140ms" }}
          >
            <Link href={primaryHref} className="btn btn-primary px-6 py-2.5 text-[15px]">
              {session?.user ? "Open dashboard" : "Get started — it’s free"} <ArrowRight className="size-4" />
            </Link>
            <a href="#how" className="btn px-6 py-2.5 text-[15px]">
              See how it works
            </a>
          </div>
        </div>

        {/* Product mockup */}
        <div className="animate-rise mx-auto max-w-5xl px-5 pb-20" style={{ animationDelay: "200ms" }}>
          <DashboardMockup />
        </div>
      </section>

      {/* Bento features */}
      <section id="features" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-20">
        <SectionHead
          eyebrow="Features"
          title="Everything about your network. One place."
          body="The power of Nmap, ping and a packet sniffer — combined into a calm, live dashboard with history and alerts."
        />
        <div className="grid auto-rows-[minmax(180px,auto)] gap-4 md:grid-cols-6">
          <Bento className="md:col-span-4" icon={Boxes} tone="#0a84ff" title="Every device, discovered">
            IP, MAC, vendor and hostname for everything on the LAN — phones, laptops, printers, TVs and IoT —
            grouped by type with uptime history.
            <div className="mt-5 flex flex-wrap gap-2">
              {["Router", "iPhone", "MacBook", "Printer", "Smart TV", "Camera", "NAS"].map((d) => (
                <span key={d} className="pill bg-panel-2 text-muted">{d}</span>
              ))}
            </div>
          </Bento>
          <Bento className="md:col-span-2" icon={ShieldCheck} tone="#30d158" title="Attack detection">
            ARP spoofing, port scans, SYN &amp; ICMP floods, rogue DHCP and unknown devices — caught instantly.
          </Bento>
          <Bento className="md:col-span-2" icon={Gauge} tone="#bf5af2" title="Latency & loss">
            Round-trip time, jitter and packet loss to every device, the gateway and the internet.
          </Bento>
          <Bento className="md:col-span-2" icon={ScanLine} tone="#ff9f0a" title="Port scanning">
            Open TCP &amp; UDP ports with service banners, flagging risky services like Telnet, SMB and RDP.
          </Bento>
          <Bento className="md:col-span-2" icon={Activity} tone="#30c9b0" title="Bandwidth">
            Throughput over time, top talkers and a live protocol breakdown.
          </Bento>
          <Bento className="md:col-span-3" icon={Lock} tone="#ff453a" title="One-click defence">
            Block an attacker from the dashboard and the agent drops its traffic with a firewall rule. Pin the
            gateway’s ARP entry so spoofing can’t take hold.
          </Bento>
          <Bento className="md:col-span-3" icon={Bell} tone="#5e5ce6" title="Alerts & reports">
            Severity-ranked alerts with email notifications, CSV exports and a printable network report.
          </Bento>
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="scroll-mt-20 border-y border-line bg-panel/60">
        <div className="mx-auto max-w-5xl px-5 py-20">
          <SectionHead
            eyebrow="How it works"
            title="Up and running in a minute."
            body="A website can’t reach inside your LAN, so a tiny agent does the scanning and streams results here — securely signed."
          />
          <div className="grid gap-5 sm:grid-cols-3">
            {[
              { icon: Terminal, title: "Run one command", body: "Copy your personal one-liner from the dashboard and paste it into a terminal." },
              { icon: Network, title: "It scans your LAN", body: "The agent discovers devices, measures performance and watches for attacks." },
              { icon: Zap, title: "Watch it live", body: "Devices, charts and alerts appear on the dashboard and update every few seconds." },
            ].map((s, i) => (
              <div key={s.title} className="card card-hover p-6">
                <div className="flex items-center gap-3">
                  <div className="flex size-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#5ac8fa] to-[#0a63ff] text-white shadow-sm">
                    <s.icon className="size-5" strokeWidth={1.9} />
                  </div>
                  <span className="text-xs font-semibold tracking-wide text-subtle">STEP {i + 1}</span>
                </div>
                <h3 className="mt-4 text-[16px] font-semibold tracking-tight">{s.title}</h3>
                <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{s.body}</p>
              </div>
            ))}
          </div>
          <div className="mt-8 overflow-hidden rounded-2xl border border-line bg-[#0b0b0d] shadow-lg">
            <div className="flex items-center gap-1.5 border-b border-white/5 px-4 py-2.5">
              <span className="size-2.5 rounded-full bg-[#ff5f57]" />
              <span className="size-2.5 rounded-full bg-[#febc2e]" />
              <span className="size-2.5 rounded-full bg-[#28c840]" />
              <span className="ml-3 text-[11px] text-white/40">Terminal</span>
            </div>
            <div className="overflow-x-auto p-5 font-mono text-[13px] leading-relaxed text-[#d6d6dc]">
              <div>
                <span className="text-[#636366]">$</span> curl -fsSL{" "}
                <span className="text-[#64d2ff]">https://netwatch-beige.vercel.app/install.sh</span> | NETWATCH_API_KEY=
                <span className="text-[#30d158]">&lt;your-key&gt;</span> bash
              </div>
              <div className="mt-2 text-[#8e8e93]">› Downloading the NetWatch agent…</div>
              <div className="text-[#8e8e93]">› Setting up a Python environment…</div>
              <div className="text-[#30d158]">› sweep: 27 devices up</div>
            </div>
          </div>
        </div>
      </section>

      {/* Platforms */}
      <section id="platforms" className="mx-auto max-w-5xl scroll-mt-20 px-5 py-20">
        <SectionHead eyebrow="Platforms" title="Runs where you do." body="One agent, three platforms. The dashboard works in any browser." />
        <div className="grid gap-4 sm:grid-cols-3">
          {[
            { icon: Laptop, name: "Linux", note: "Everything, including attack detection and blocking." },
            { icon: Monitor, name: "Windows", note: "Discovery, latency, port scans, bandwidth and Windows Firewall blocking." },
            { icon: Apple, name: "macOS", note: "Discovery, latency, port scans and bandwidth." },
          ].map((p) => (
            <div key={p.name} className="card card-hover p-6 text-center">
              <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-panel-2">
                <p.icon className="size-6" strokeWidth={1.6} />
              </div>
              <h3 className="mt-4 text-[16px] font-semibold">{p.name}</h3>
              <p className="mt-1.5 text-[13.5px] text-muted">{p.note}</p>
            </div>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="px-5 pb-24">
        <div className="relative mx-auto max-w-5xl overflow-hidden rounded-[28px] bg-gradient-to-br from-[#0a63ff] via-[#3a4cff] to-[#8e3dff] px-6 py-16 text-center text-white shadow-lg sm:py-20">
          <div className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full bg-white/15 blur-3xl" />
          <h2 className="relative text-[32px] leading-tight font-semibold tracking-[-0.03em] sm:text-[44px]">
            Ready to watch your network?
          </h2>
          <p className="relative mx-auto mt-3 max-w-md text-[16px] text-white/80">
            Create a free account, open the dashboard, and connect your network whenever you like.
          </p>
          <Link
            href={primaryHref}
            className="relative mt-8 inline-flex items-center gap-2 rounded-full bg-white px-6 py-2.5 text-[15px] font-medium text-[#0a63ff] shadow-sm transition-transform hover:scale-[1.02] active:scale-[0.98]"
          >
            {session?.user ? "Open dashboard" : "Get started"} <ArrowRight className="size-4" />
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-5 py-7 text-xs text-muted sm:flex-row">
          <div className="flex items-center gap-2">
            <Logo size={20} />
            <span>NetWatch · CN Lab · Group 10 · FAST NUCES Peshawar</span>
          </div>
          <div className="w-44">
            <ThemeToggle compact />
          </div>
        </div>
      </footer>
    </div>
  );
}

function SectionHead({ eyebrow, title, body }: { eyebrow: string; title: string; body: string }) {
  return (
    <div className="mx-auto mb-12 max-w-2xl text-center">
      <div className="text-[13px] font-semibold text-accent">{eyebrow}</div>
      <h2 className="mt-2 text-[32px] leading-tight font-semibold tracking-[-0.03em] text-balance sm:text-[40px]">{title}</h2>
      <p className="mt-3 text-[16px] leading-relaxed text-muted text-balance">{body}</p>
    </div>
  );
}

function Bento({
  className = "",
  icon: Icon,
  tone,
  title,
  children,
}: {
  className?: string;
  icon: typeof Boxes;
  tone: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className={`card card-hover flex flex-col p-6 ${className}`}>
      <div
        className="flex size-10 items-center justify-center rounded-xl"
        style={{ background: `color-mix(in srgb, ${tone} 14%, transparent)`, color: tone }}
      >
        <Icon className="size-5" strokeWidth={1.9} />
      </div>
      <h3 className="mt-4 text-[17px] font-semibold tracking-tight">{title}</h3>
      <div className="mt-1.5 text-[14px] leading-relaxed text-muted">{children}</div>
    </div>
  );
}

/** A static, CSS/SVG illustration of the dashboard for the hero. */
function DashboardMockup() {
  const area = "M0,70 C30,62 50,40 80,44 C110,48 120,20 150,24 C180,28 190,52 220,48 C250,44 270,14 300,18 C330,22 345,40 360,36 L360,100 L0,100 Z";
  const line = "M0,70 C30,62 50,40 80,44 C110,48 120,20 150,24 C180,28 190,52 220,48 C250,44 270,14 300,18 C330,22 345,40 360,36";
  return (
    <div className="rounded-[22px] border border-line bg-panel/80 p-2 shadow-lg backdrop-blur">
      <div className="overflow-hidden rounded-[16px] border border-line bg-bg">
        {/* window chrome */}
        <div className="flex items-center gap-1.5 border-b border-line bg-panel px-4 py-2.5">
          <span className="size-2.5 rounded-full bg-[#ff5f57]" />
          <span className="size-2.5 rounded-full bg-[#febc2e]" />
          <span className="size-2.5 rounded-full bg-[#28c840]" />
          <div className="mx-auto rounded-md bg-panel-2 px-10 py-0.5 text-[10.5px] text-subtle">netwatch-beige.vercel.app/dashboard</div>
        </div>
        <div className="flex">
          {/* sidebar */}
          <div className="hidden w-40 shrink-0 space-y-1 border-r border-line bg-panel/60 p-3 sm:block">
            {["Overview", "Devices", "Traffic", "Topology", "Alerts", "Defence"].map((n, i) => (
              <div
                key={n}
                className={`rounded-lg px-2.5 py-1.5 text-[11px] ${i === 0 ? "bg-accent font-medium text-white" : "text-muted"}`}
              >
                {n}
              </div>
            ))}
          </div>
          {/* content */}
          <div className="min-w-0 flex-1 space-y-3 p-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-1 flex items-center gap-3 rounded-xl border border-line bg-panel p-3">
                <svg width="52" height="52" className="-rotate-90">
                  <circle cx="26" cy="26" r="21" fill="none" stroke="var(--panel-2)" strokeWidth="6" />
                  <circle cx="26" cy="26" r="21" fill="none" stroke="var(--ok)" strokeWidth="6" strokeLinecap="round" strokeDasharray="132" strokeDashoffset="13" />
                </svg>
                <div>
                  <div className="text-[18px] leading-none font-semibold">92</div>
                  <div className="mt-1 text-[10px] text-ok">Excellent</div>
                </div>
              </div>
              {[
                ["Devices", "27/29"],
                ["Latency", "2.1 ms"],
              ].map(([k, v]) => (
                <div key={k} className="rounded-xl border border-line bg-panel p-3">
                  <div className="text-[10px] text-muted">{k}</div>
                  <div className="mt-1 text-[18px] leading-none font-semibold">{v}</div>
                </div>
              ))}
            </div>
            <div className="rounded-xl border border-line bg-panel p-3">
              <div className="mb-2 text-[10px] text-muted">Bandwidth</div>
              <svg viewBox="0 0 360 100" className="h-28 w-full" preserveAspectRatio="none">
                <defs>
                  <linearGradient id="mk-a" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="var(--chart-1)" stopOpacity=".3" />
                    <stop offset="1" stopColor="var(--chart-1)" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path d={area} fill="url(#mk-a)" />
                <path d={line} fill="none" stroke="var(--chart-1)" strokeWidth="2" />
              </svg>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {[
                ["Port scan detected", "192.168.1.66", "var(--bad)"],
                ["New device joined", "192.168.1.42", "var(--warn)"],
              ].map(([t, ip, c]) => (
                <div key={t} className="flex items-center gap-2.5 rounded-xl border border-line bg-panel p-2.5">
                  <span className="size-2 rounded-full" style={{ background: c }} />
                  <div className="min-w-0">
                    <div className="truncate text-[11px] font-medium">{t}</div>
                    <div className="font-mono text-[10px] text-muted">{ip}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
