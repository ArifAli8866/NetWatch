import Link from "next/link";
import type { ReactNode } from "react";
import {
  Activity,
  Apple,
  ArrowRight,
  Bell,
  BookOpen,
  Boxes,
  Check,
  Code2,
  Gauge,
  Heart,
  Home,
  Laptop,
  Lock,
  Monitor,
  Network,
  ScanLine,
  Server,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Wrench,
  Zap,
} from "lucide-react";
import { auth } from "@/auth";
import {
  FaqAccordion,
  InstallTerminal,
  LivePulsePill,
  NotchNavbar,
  ShowcaseTabs,
} from "@/components/landing-interactive";
import { Logo } from "@/components/sidebar";
import { ThemeToggle } from "@/components/theme-toggle";

export const metadata = {
  title: "NetWatch — see and defend your network",
  description:
    "A crisp network monitoring and defence dashboard that discovers devices via ARP, ICMP, mDNS, and NetBIOS, measures latency and bandwidth, scans TCP/UDP ports, and blocks attacks.",
};

const PROTOCOLS = ["ARP", "ICMP", "TCP", "UDP", "DNS", "mDNS", "NetBIOS", "DHCP", "SSDP"] as const;

export default async function Landing() {
  const session = await auth();
  const signedIn = Boolean(session?.user);
  const primaryHref = signedIn ? "/dashboard" : "/signup";

  return (
    <div id="hero" className="min-h-[100dvh] overflow-x-clip bg-bg text-fg">
      <NotchNavbar signedIn={signedIn} />

      {/* Atmospheric Cobalt-to-Sky Hero (Supaste-inspired glass showcase + macOS notch framing) */}
      <section className="relative isolate pt-24 pb-16 sm:pt-32 sm:pb-24">
        {/* Top atmospheric sky backdrop fading seamlessly into the page surface */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[760px] overflow-hidden sm:h-[900px]"
        >
          <div
            className="absolute -inset-x-16 -top-20 h-[760px] blur-[46px] sm:h-[880px]"
            style={{
              background:
                "linear-gradient(180deg, #0b1066 0%, #005ae0 26%, #2e9aff 56%, rgba(120, 210, 255, 0.28) 78%, transparent 100%)",
            }}
          />
          <div
            className="absolute inset-x-0 bottom-0 h-44"
            style={{ background: "linear-gradient(180deg, transparent 0%, var(--bg) 100%)" }}
          />
        </div>

        <div className="mx-auto max-w-5xl px-4 text-center text-white sm:px-6">
          <Link
            href={primaryHref}
            className="animate-rise inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/12 px-3.5 py-1 text-[12.5px] font-medium text-white backdrop-blur-md transition-colors hover:bg-white/20"
          >
            <span className="size-1.5 rounded-full bg-[#30d158]" />
            Linux, Windows &amp; macOS · mDNS &amp; NetBIOS discovery
            <ArrowRight className="size-3" />
          </Link>

          <h1 className="animate-rise mt-6 text-[42px] leading-[1.03] font-semibold tracking-[-0.04em] text-balance sm:text-[68px]">
            See every device.
            <br />
            <span className="text-white/90">Defend your LAN.</span>
          </h1>

          <p
            className="animate-rise mx-auto mt-5 max-w-2xl text-[16px] leading-relaxed text-white/85 text-balance sm:text-[18.5px]"
            style={{ animationDelay: "70ms" }}
          >
            NetWatch streams live Layer-2 discovery, latency, UDP/TCP port scans, and packet-based attack alerts from a
            tiny LAN agent straight into your private web workspace.
          </p>

          <div
            className="animate-rise mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row"
            style={{ animationDelay: "130ms" }}
          >
            <Link
              href={primaryHref}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-white px-6 text-[14.5px] font-semibold text-[#0a0d14] shadow-[0_14px_34px_rgba(4,16,52,0.28)] transition-all hover:scale-[1.02] active:scale-[0.98]"
            >
              {signedIn ? "Open dashboard" : "Get started — it’s free"}
              <ArrowRight className="size-4 text-[#006fff]" strokeWidth={2.2} />
            </Link>
            <a
              href="#showcase"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-white/25 bg-white/14 px-6 text-[14.5px] font-medium text-white backdrop-blur-md transition-colors hover:bg-white/22 active:scale-[0.98]"
            >
              Explore modules
            </a>
          </div>

          <ul
            className="animate-rise mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[12.5px] font-medium text-white/85"
            style={{ animationDelay: "180ms" }}
          >
            {[
              "Private workspace per account",
              "HMAC-SHA256 telemetry",
              "Local PGlite or Neon PostgreSQL",
            ].map((item) => (
              <li key={item} className="inline-flex items-center gap-1.5">
                <Check className="size-3.5 text-[#78e8a2]" strokeWidth={2.4} />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Hero Product Stage: Translucent Glass Desktop Frame + Overlapping Companion Guard Window */}
        <div
          className="animate-rise relative mx-auto mt-12 max-w-[1040px] px-4 sm:px-6"
          style={{ animationDelay: "220ms" }}
        >
          <HeroGlassStage />
        </div>
      </section>

      {/* Protocol Bar */}
      <section aria-label="Supported protocols" className="mx-auto max-w-5xl px-4 pb-12 text-center sm:px-6">
        <p className="text-[12px] font-medium tracking-wide text-subtle uppercase">
          Passive inspection &amp; probing across core network protocols
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {PROTOCOLS.map((proto) => (
            <span
              key={proto}
              className="rounded-full border border-line bg-panel px-3.5 py-1 font-mono text-[12px] font-medium text-muted shadow-[var(--shadow-sm)]"
            >
              {proto}
            </span>
          ))}
        </div>
      </section>

      {/* Interactive Showcase */}
      <section id="showcase" className="mx-auto max-w-6xl scroll-mt-24 px-4 py-16 sm:px-6 sm:py-20">
        <SectionHead
          eyebrow="Showcase"
          title="Your network, wherever you monitor it."
          body="Switch between modules to inspect how discovery, packet rules, TCP/UDP port probing, and firewall actions work together."
        />
        <ShowcaseTabs />
      </section>

      {/* Asymmetric Bento Features */}
      <section id="features" className="mx-auto max-w-6xl scroll-mt-24 px-4 py-16 sm:px-6 sm:py-20">
        <SectionHead
          eyebrow="Capabilities"
          title="Everything on your wire. One calm cockpit."
          body="Device inventory, throughput analytics, port risk scanning, and real-time firewall enforcement built into a single dashboard."
        />
        <div className="grid auto-rows-[minmax(185px,auto)] gap-4 md:grid-cols-6">
          <Bento className="md:col-span-4" icon={Boxes} tone="#006fff" title="Every device, discovered & named">
            Combines Layer-2 ARP sweeps with unprivileged ICMP sweeps, two-miss PresenceTracker anti-flap, OUI vendor
            tables, and reverse-DNS → mDNS → NetBIOS name lookup.
            <div className="mt-5 flex flex-wrap gap-2">
              {["Router", "iPhone · mDNS", "Windows · NetBIOS", "Printer", "Smart TV", "Camera", "ESP32 IoT"].map(
                (d) => (
                  <span key={d} className="pill bg-panel-2 text-muted">
                    {d}
                  </span>
                ),
              )}
            </div>
          </Bento>

          <Bento className="md:col-span-2" icon={ShieldCheck} tone="#30a14e" title="Live attack detection">
            Catches ARP spoofing, port scans, SYN/ICMP floods, rogue DHCP offers/ACKs, and unknown hosts with cooldowns
            and trusted-host exclusions.
          </Bento>

          <Bento className="md:col-span-2" icon={Gauge} tone="#0ea5e9" title="Latency, jitter & loss">
            Tracks min/avg/max round-trip times, jitter, and packet loss toward your router, internet target, and
            individual LAN devices.
          </Bento>

          <Bento className="md:col-span-2" icon={ScanLine} tone="#c7820a" title="TCP & UDP port scanning">
            Runs a built-in pure-Python scanner on every OS (no Nmap required), grabbing service banners and highlighting
            risky SMB, Telnet, FTP, or RDP ports.
          </Bento>

          <Bento className="md:col-span-2" icon={Activity} tone="#0284c7" title="Traffic & protocol breakdown">
            Charts interface throughput over 1h/6h/24h/7d, ranks top bandwidth talkers, and breaks down TCP, UDP, ICMP,
            DNS, HTTP, and ARP shares.
          </Bento>

          <Bento className="md:col-span-3" icon={Lock} tone="#e5342a" title="Remote firewall defence">
            Issue instant block/unblock commands from the dashboard — applied via iptables (IP &amp; MAC) on Linux or
            Windows Defender Firewall rules — plus Linux gateway ARP pinning.
          </Bento>

          <Bento className="md:col-span-3" icon={Bell} tone="#006fff" title="Alerts, webhooks & reports">
            Search alerts by keyword, severity, type, or status; trigger SMTP email or standalone webhook alerts; and
            export devices, alerts, latency, traffic, or ports as CSV/PDF.
          </Bento>
        </div>
      </section>

      {/* Setup / How It Works */}
      <section id="how" className="scroll-mt-24 border-y border-line bg-panel/60">
        <div className="mx-auto max-w-5xl px-4 py-16 sm:px-6 sm:py-20">
          <SectionHead
            eyebrow="How it works"
            title="Running inside your LAN in under a minute."
            body="Because cloud servers cannot reach behind NAT firewalls, a lightweight agent runs locally and streams HMAC-signed telemetry every 5 seconds."
          />
          <div className="grid gap-4 sm:grid-cols-3">
            {[
              {
                icon: Terminal,
                title: "Copy your personal key",
                body: "Sign up to open your private workspace and grab the pre-configured Linux, macOS, or Windows command.",
              },
              {
                icon: Network,
                title: "Scan & resolve your subnet",
                body: "The agent automatically detects interface, subnet, gateway, vendors, and mDNS/NetBIOS device names.",
              },
              {
                icon: Zap,
                title: "Monitor & respond live",
                body: "Watch charts, diagnostics, and alerts stream in real time, and dispatch firewall or scan commands back.",
              },
            ].map((s, i) => (
              <div key={s.title} className="card card-hover rounded-[24px] p-6">
                <div className="flex items-center gap-3">
                  <div className="flex size-10 items-center justify-center rounded-xl bg-accent text-white shadow-sm">
                    <s.icon className="size-5" strokeWidth={1.9} />
                  </div>
                  <span className="font-mono text-[11.5px] font-semibold tracking-wider text-subtle uppercase">
                    Step 0{i + 1}
                  </span>
                </div>
                <h3 className="mt-4 text-[16px] font-semibold tracking-tight">{s.title}</h3>
                <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{s.body}</p>
              </div>
            ))}
          </div>
          <InstallTerminal />
        </div>
      </section>

      {/* Audience Use Cases (Supaste-inspired clean gallery grid) */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
        <SectionHead
          eyebrow="Built for every setup"
          title="From home routers to university network labs."
          body="Every tool stays clean, fast, and practical whether you are debugging one smart bulb or auditing an entire subnet."
        />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            {
              icon: Home,
              title: "Homelabs & self-hosters",
              desc: "Keep Raspberry Pis, NAS boxes, cameras, and VLAN hosts visible with 24-hour uptime bars and bandwidth history.",
            },
            {
              icon: BookOpen,
              title: "Computer Networks labs",
              desc: "Demonstrate ARP spoofing defence, ICMP/TCP latency curves, DNS/mDNS packets, and firewall mitigation live.",
            },
            {
              icon: Code2,
              title: "Developers",
              desc: "Spot exposed local dev servers, open Docker ports, or sudden packet loss right from your browser.",
            },
            {
              icon: Server,
              title: "Small studios & offices",
              desc: "Receive critical alert emails or webhooks the moment an unknown MAC joins or a host triggers a port scan.",
            },
            {
              icon: Wrench,
              title: "Remote diagnostics",
              desc: "Run ping, traceroute, DNS queries, speed tests, and port scans on the remote LAN agent without SSH access.",
            },
            {
              icon: ShieldAlert,
              title: "Wi-Fi security audits",
              desc: "Quickly uncover risky legacy services (FTP, Telnet, SMB, RDP) and inspect protocol spikes in seconds.",
            },
          ].map((card) => (
            <div key={card.title} className="card card-hover rounded-[24px] p-6">
              <div className="flex size-10 items-center justify-center rounded-xl bg-panel-2 text-fg">
                <card.icon className="size-5" strokeWidth={1.8} />
              </div>
              <h3 className="mt-4 text-[16px] font-semibold tracking-tight">{card.title}</h3>
              <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{card.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Platforms */}
      <section id="platforms" className="mx-auto max-w-5xl scroll-mt-24 px-4 pb-16 sm:px-6 sm:pb-20">
        <SectionHead
          eyebrow="Platforms"
          title="One agent, three operating systems."
          body="Core discovery, latency, UDP/TCP port scans, and bandwidth telemetry work out of the box across every desktop OS."
        />
        <div className="grid gap-4 sm:grid-cols-3">
          {[
            {
              icon: Laptop,
              name: "Linux",
              note: "Full suite: ARP sweeps, Scapy packet attack detection, iptables blocking, and static gateway ARP pinning.",
            },
            {
              icon: Monitor,
              name: "Windows",
              note: "Ping/ARP discovery, latency, pure-Python TCP/UDP scans, NetBIOS names, bandwidth, and netsh Firewall blocking.",
            },
            {
              icon: Apple,
              name: "macOS",
              note: "ICMP discovery, mDNS hostname resolution, pure-Python port scanning, diagnostics, and live throughput telemetry.",
            },
          ].map((p) => (
            <div key={p.name} className="card card-hover rounded-[24px] p-6 text-center">
              <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-panel-2 text-fg">
                <p.icon className="size-6" strokeWidth={1.6} />
              </div>
              <h3 className="mt-4 text-[16px] font-semibold">{p.name}</h3>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">{p.note}</p>
            </div>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="mx-auto max-w-5xl scroll-mt-24 px-4 pb-20 sm:px-6">
        <SectionHead
          eyebrow="FAQ"
          title="Answers before you deploy."
          body="Everything you need to know about the LAN agent architecture, privileges, local mode, and data privacy."
        />
        <FaqAccordion />
      </section>

      {/* Closing Cobalt Banner CTA */}
      <section className="px-4 pb-20 sm:px-6">
        <div className="relative mx-auto max-w-5xl overflow-hidden rounded-[32px] bg-gradient-to-br from-[#0a2d9c] via-[#006fff] to-[#0ea5e9] px-6 py-16 text-center text-white shadow-[0_24px_60px_-20px_rgba(0,111,255,0.45)] sm:py-20">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full bg-white/18 blur-3xl"
          />
          <h2 className="relative text-[30px] leading-tight font-semibold tracking-[-0.03em] sm:text-[44px]">
            Ready to watch your network?
          </h2>
          <p className="relative mx-auto mt-3 max-w-md text-[15.5px] text-white/85">
            Create your free workspace, paste one installer line, and see every host come online in seconds.
          </p>
          <div className="relative mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              href={primaryHref}
              className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-6 text-[14.5px] font-semibold text-[#0a0d14] shadow-sm transition-transform hover:scale-[1.02] active:scale-[0.98]"
            >
              {signedIn ? "Open dashboard" : "Get started free"}
              <ArrowRight className="size-4 text-[#006fff]" strokeWidth={2.2} />
            </Link>
            <Link
              href="/api/health"
              className="inline-flex h-11 items-center rounded-full border border-white/30 bg-white/12 px-5 text-[14px] font-medium text-white backdrop-blur transition-colors hover:bg-white/20"
            >
              System status
            </Link>
          </div>
        </div>
      </section>

      {/* Footer — Supaste-matched inverted top cutout, multi-column nav, editorial tagline & subtle giant wordmark */}
      <footer className="relative overflow-hidden bg-[#000000] text-white">
        <div className="relative mx-auto flex max-w-[1200px] flex-col gap-10 px-6 pt-24 pb-8 sm:px-10 lg:flex-row lg:items-start">
          {/* Inverted page-surface tongue dipping down into the black footer with concave corner fillets */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 right-6 left-6 h-10 rounded-b-[18px] sm:right-10 sm:left-10"
            style={{ backgroundColor: "var(--bg)" }}
          >
            <svg viewBox="0 0 20 20" className="absolute top-0 -left-5 size-5 rotate-90">
              <path d="M 0 0 L 20 0 C 8.954 0 0 8.954 0 20 Z" fill="var(--bg)" />
            </svg>
            <svg viewBox="0 0 20 20" className="absolute top-0 -right-5 size-5">
              <path d="M 0 0 L 20 0 C 8.954 0 0 8.954 0 20 Z" fill="var(--bg)" />
            </svg>
          </div>

          {/* Left Column (Brand, Editorial Slogan, CTA & Credits) */}
          <div className="flex flex-col items-start gap-5 lg:flex-[2]">
            <div className="flex items-center gap-2.5">
              <Logo size={30} />
              <span className="text-[15.5px] font-semibold tracking-[-0.02em] text-white">NetWatch</span>
              <span className="text-[14px] tracking-[-0.02em] text-white/40">LAN &amp; Cloud</span>
            </div>

            <div className="tracking-[-0.04em]">
              <p className="text-[30px] leading-[1.02] font-bold text-white">See every device.</p>
              <p className="font-[family-name:var(--font-serif)] text-[34px] leading-[1.02] font-normal italic text-white">
                Defend your LAN.
              </p>
            </div>

            <p className="max-w-md text-[14px] leading-relaxed text-white/60">
              NetWatch saves your LAN device inventory, latency metrics, TCP/UDP port scans, and live attack alerts in
              one calm dashboard, so you can monitor and defend every host in seconds.
            </p>

            <Link
              href={primaryHref}
              className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-[13.5px] font-medium text-[#050507] transition-transform hover:scale-[1.02] active:scale-[0.98]"
            >
              <Terminal className="size-4 text-[#006fff]" strokeWidth={2.2} />
              <span>{signedIn ? "Open dashboard" : "Start monitoring free"}</span>
            </Link>

            <div className="pt-1 space-y-2.5 text-[12.5px]">
              <p className="text-white/45">&copy; 2026 NetWatch · All rights reserved</p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-white/65">
                <span className="inline-flex items-center gap-1.5">
                  <span>Built with</span>
                  <Heart className="size-3.5 fill-[#0080ff] text-[#0080ff]" aria-hidden="true" />
                  <span>by Group 10 · FAST NUCES Peshawar</span>
                </span>
                <div className="w-36 text-fg">
                  <ThemeToggle compact />
                </div>
              </div>
            </div>
          </div>

          {/* Right Three Navigation Columns */}
          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:flex lg:flex-[3] lg:gap-10">
            <div className="flex flex-1 flex-col gap-5">
              <h3 className="text-[13.5px] font-semibold tracking-tight text-white">Menu</h3>
              <ul className="flex flex-col gap-3.5 text-[13.5px] text-white/60">
                <li><a href="#hero" className="transition-colors hover:text-white">Home</a></li>
                <li><a href="#showcase" className="transition-colors hover:text-white">Showcase</a></li>
                <li><a href="#features" className="transition-colors hover:text-white">Features</a></li>
                <li><a href="#how" className="transition-colors hover:text-white">Setup</a></li>
                <li><a href="#faq" className="transition-colors hover:text-white">FAQ</a></li>
              </ul>
            </div>

            <div className="flex flex-1 flex-col gap-5">
              <h3 className="text-[13.5px] font-semibold tracking-tight text-white">Workspace</h3>
              <ul className="flex flex-col gap-3.5 text-[13.5px] text-white/60">
                <li><Link href="/dashboard" className="transition-colors hover:text-white">Overview</Link></li>
                <li><Link href="/dashboard/devices" className="transition-colors hover:text-white">Devices</Link></li>
                <li><Link href="/dashboard/alerts" className="transition-colors hover:text-white">Alerts</Link></li>
                <li><Link href="/dashboard/defence" className="transition-colors hover:text-white">Defence</Link></li>
                <li><Link href="/api/health" className="transition-colors hover:text-white">System health</Link></li>
              </ul>
            </div>

            <div className="col-span-2 flex flex-1 flex-col gap-5 sm:col-span-1">
              <h3 className="text-[13.5px] font-semibold tracking-tight text-white">Modules</h3>
              <ul className="flex flex-col gap-3.5 text-[13.5px] text-white/60">
                <li><a href="#showcase" className="transition-colors hover:text-white">Device Discovery</a></li>
                <li><a href="#showcase" className="transition-colors hover:text-white">Attack Detector</a></li>
                <li><a href="#showcase" className="transition-colors hover:text-white">TCP &amp; UDP Scanner</a></li>
                <li><a href="#showcase" className="transition-colors hover:text-white">Firewall Defence</a></li>
                <li><a href="#platforms" className="transition-colors hover:text-white">Linux Agent</a></li>
                <li><a href="#platforms" className="transition-colors hover:text-white">Windows Agent</a></li>
                <li><a href="#platforms" className="transition-colors hover:text-white">macOS Agent</a></li>
                <li><Link href="/login" className="transition-colors hover:text-white">Sign in</Link></li>
                <li><Link href="/signup" className="transition-colors hover:text-white">Create account</Link></li>
              </ul>
            </div>
          </div>
        </div>

        {/* Full-width bottom subtle cropped NetWatch wordmark matching Supaste footer bottom */}
        <div aria-hidden="true" className="mx-auto w-full max-w-[1200px] overflow-hidden px-4 pt-2 sm:px-8">
          <svg viewBox="0 0 1200 245" className="block h-[88px] w-full select-none sm:h-[175px] lg:h-[245px]">
            <text
              x="600"
              y="222"
              textAnchor="middle"
              fill="#121212"
              fontSize="246"
              fontWeight="700"
              letterSpacing="-10"
              style={{ fontFamily: "var(--font-geist-sans), sans-serif" }}
            >
              NetWatch
            </text>
          </svg>
        </div>
      </footer>
    </div>
  );
}

function SectionHead({ eyebrow, title, body }: { eyebrow: string; title: string; body: string }) {
  return (
    <div className="mx-auto mb-10 max-w-2xl text-center">
      <div className="inline-flex items-center rounded-full border border-line bg-panel px-3 py-1 text-[12px] font-semibold tracking-wide text-accent shadow-[var(--shadow-sm)]">
        {eyebrow}
      </div>
      <h2 className="mt-3 text-[30px] leading-tight font-semibold tracking-[-0.03em] text-balance sm:text-[40px]">
        {title}
      </h2>
      <p className="mt-3 text-[15.5px] leading-relaxed text-muted text-balance">{body}</p>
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
    <div className={`card card-hover flex flex-col rounded-[26px] p-6 sm:p-7 ${className}`}>
      <div
        className="flex size-10 items-center justify-center rounded-xl"
        style={{ background: `color-mix(in srgb, ${tone} 13%, transparent)`, color: tone }}
      >
        <Icon className="size-5" strokeWidth={1.9} />
      </div>
      <h3 className="mt-4 text-[17px] font-semibold tracking-tight">{title}</h3>
      <div className="mt-1.5 text-[14px] leading-relaxed text-muted">{children}</div>
    </div>
  );
}

/** Frosted glass desktop preview + overlapping companion live monitor card (Supaste hero silhouette). */
function HeroGlassStage() {
  const area =
    "M0,72 C28,64 52,38 82,42 C112,46 124,20 156,24 C188,28 196,50 228,44 C260,38 278,12 310,16 C336,20 348,36 360,32 L360,100 L0,100 Z";
  const line =
    "M0,72 C28,64 52,38 82,42 C112,46 124,20 156,24 C188,28 196,50 228,44 C260,38 278,12 310,16 C336,20 348,36 360,32";

  return (
    <div className="relative">
      {/* Main Refractive Frosted Glass Desktop Frame */}
      <div className="rounded-[28px] border border-white/55 bg-white/24 p-2 backdrop-blur-xl shadow-[inset_0_1px_1px_rgba(255,255,255,0.65),0_28px_70px_-15px_rgba(4,22,68,0.34)] sm:p-3.5">
        <div className="overflow-hidden rounded-[20px] border border-line bg-bg text-left shadow-sm">
          {/* macOS Window Chrome */}
          <div className="flex items-center justify-between border-b border-line bg-panel px-4 py-2.5">
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <span className="size-2.5 rounded-full bg-[#ff5f57]" />
              <span className="size-2.5 rounded-full bg-[#febc2e]" />
              <span className="size-2.5 rounded-full bg-[#28c840]" />
            </div>
            <div className="rounded-md bg-panel-2 px-6 py-0.5 font-mono text-[10.5px] text-subtle sm:px-10">
              netwatch-beige.vercel.app/dashboard
            </div>
            <span className="hidden font-mono text-[10.5px] font-medium text-ok sm:inline">Connected</span>
          </div>

          <div className="flex">
            {/* Sidebar preview */}
            <div className="hidden w-44 shrink-0 space-y-1 border-r border-line bg-panel/65 p-3 sm:block">
              {["Overview", "Devices", "Traffic", "Topology", "Alerts", "Defence", "Diagnostics"].map((n, i) => (
                <div
                  key={n}
                  className={`rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium ${
                    i === 0 ? "bg-[#006fff] text-white" : "text-muted"
                  }`}
                >
                  {n}
                </div>
              ))}
            </div>

            {/* Dashboard body preview */}
            <div className="min-w-0 flex-1 space-y-3 p-3.5 sm:p-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="flex items-center gap-3 rounded-xl border border-line bg-panel p-3">
                  <svg width="48" height="48" className="-rotate-90 shrink-0" aria-hidden="true">
                    <circle cx="24" cy="24" r="19" fill="none" stroke="var(--panel-2)" strokeWidth="5.5" />
                    <circle
                      cx="24"
                      cy="24"
                      r="19"
                      fill="none"
                      stroke="var(--ok)"
                      strokeWidth="5.5"
                      strokeLinecap="round"
                      strokeDasharray="119.4"
                      strokeDashoffset="9.5"
                    />
                  </svg>
                  <div>
                    <div className="text-[19px] leading-none font-semibold">94</div>
                    <div className="mt-1 text-[10.5px] font-medium text-ok">Excellent health</div>
                  </div>
                </div>

                <div className="rounded-xl border border-line bg-panel p-3">
                  <div className="text-[10.5px] text-muted">Active hosts</div>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="text-[19px] leading-none font-semibold">27/29</span>
                    <span className="text-[10.5px] text-ok">24h · 99.4%</span>
                  </div>
                </div>

                <div className="rounded-xl border border-line bg-panel p-3">
                  <div className="text-[10.5px] text-muted">Gateway RTT</div>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="text-[19px] leading-none font-semibold">1.8 ms</span>
                    <span className="text-[10.5px] text-muted">0.0% loss</span>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-line bg-panel p-3.5">
                <div className="mb-2 flex items-center justify-between text-[11px] text-muted">
                  <span className="font-medium text-fg">Interface Bandwidth · 24h</span>
                  <span className="font-mono text-[10.5px] text-accent">184 Mbps peak</span>
                </div>
                <svg viewBox="0 0 360 100" className="h-28 w-full" preserveAspectRatio="none" aria-hidden="true">
                  <defs>
                    <linearGradient id="nw-hero-area" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0" stopColor="#006fff" stopOpacity=".28" />
                      <stop offset="1" stopColor="#006fff" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <path d={area} fill="url(#nw-hero-area)" />
                  <path d={line} fill="none" stroke="#006fff" strokeWidth="2.2" />
                </svg>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                {[
                  { name: "MacBook-Pro · mDNS", meta: "192.168.1.14 · Apple", state: "Online", dot: "var(--ok)" },
                  { name: "DESKTOP-LAB · NetBIOS", meta: "192.168.1.28 · Realtek", state: "Online", dot: "var(--ok)" },
                ].map((d) => (
                  <div key={d.name} className="flex items-center justify-between gap-2 rounded-xl border border-line bg-panel p-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="size-2 shrink-0 rounded-full" style={{ background: d.dot }} />
                      <div className="min-w-0">
                        <div className="truncate text-[11.5px] font-medium text-fg">{d.name}</div>
                        <div className="truncate font-mono text-[10px] text-muted">{d.meta}</div>
                      </div>
                    </div>
                    <span className="rounded-full bg-ok-soft px-2 py-0.5 text-[10px] font-medium text-ok">{d.state}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Overlapping Floating Dark Glass Companion Window (Supaste mobile/shelf accent) */}
      <div
        aria-hidden="true"
        className="hidden w-[264px] flex-col rounded-[28px] border border-white/20 bg-[#090b12]/88 p-4 text-left text-white backdrop-blur-2xl shadow-[0_28px_64px_rgba(0,0,0,0.48),inset_0_1px_0_rgba(255,255,255,0.2)] lg:absolute lg:-right-4 lg:-bottom-6 lg:flex"
      >
        <div className="flex items-center justify-between text-[11px] text-white/60">
          <span className="font-semibold text-white">09:41</span>
          <LivePulsePill />
        </div>

        <div className="mt-3 rounded-2xl border border-white/10 bg-white/6 p-3">
          <div className="text-[10.5px] font-medium text-white/55">Gateway protection</div>
          <div className="mt-1 flex items-center justify-between">
            <span className="text-[13px] font-semibold">192.168.1.1</span>
            <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
              Pinned
            </span>
          </div>
        </div>

        <div className="mt-2.5 space-y-2 text-[11.5px]">
          <div className="rounded-xl border border-white/10 bg-white/5 px-3 py-2">
            <div className="flex items-center justify-between">
              <span className="font-medium text-white">Port scan blocked</span>
              <span className="font-mono text-[10px] text-white/45">2m ago</span>
            </div>
            <div className="mt-0.5 font-mono text-[10.5px] text-rose-300">192.168.1.66 dropped</div>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/5 px-3 py-2">
            <div className="flex items-center justify-between">
              <span className="font-medium text-white">Unknown device</span>
              <span className="font-mono text-[10px] text-white/45">8m ago</span>
            </div>
            <div className="mt-0.5 font-mono text-[10.5px] text-amber-300">esp32-cam · mDNS</div>
          </div>
        </div>
      </div>
    </div>
  );
}
