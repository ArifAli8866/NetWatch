"use client";

import { useState, type ReactNode } from "react";
import { Copy, Check, Terminal, Shield, Eye, EyeOff, Monitor, Apple, Laptop } from "lucide-react";

export function CopyBox({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      {label ? <div className="label">{label}</div> : null}
      <div className="flex items-stretch gap-1.5">
        <code className="min-w-0 flex-1 overflow-x-auto rounded-lg bg-panel-2 px-3 py-2.5 font-mono text-xs leading-relaxed whitespace-nowrap">
          {text}
        </code>
        <button
          type="button"
          className="btn shrink-0 px-2.5"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {}
          }}
          aria-label="Copy command"
        >
          {copied ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
        </button>
      </div>
    </div>
  );
}

export function SecretField({ value }: { value: string }) {
  const [show, setShow] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-1 rounded-lg bg-panel-2 py-1 pr-1 pl-3">
      <span className="mono flex-1 truncate">{show ? value : "•".repeat(28)}</span>
      <button type="button" className="btn btn-ghost px-2" onClick={() => setShow(!show)} aria-label={show ? "Hide key" : "Show key"}>
        {show ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
      </button>
      <button
        type="button"
        className="btn btn-ghost px-2"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          } catch {}
        }}
        aria-label="Copy key"
      >
        {copied ? <span className="text-xs">Copied</span> : <Copy className="size-3.5" />}
      </button>
    </div>
  );
}

type OS = "linux" | "mac" | "windows";
const OS_TABS: { id: OS; label: string; icon: typeof Monitor }[] = [
  { id: "linux", label: "Linux", icon: Laptop },
  { id: "windows", label: "Windows", icon: Monitor },
  { id: "mac", label: "macOS", icon: Apple },
];

function installCommand(os: OS, origin: string, apiKey: string) {
  if (os === "windows") {
    return `$env:NETWATCH_SERVER="${origin}"; $env:NETWATCH_API_KEY="${apiKey}"; irm ${origin}/install.ps1 | iex`;
  }
  return `curl -fsSL ${origin}/install.sh | NETWATCH_SERVER=${origin} NETWATCH_API_KEY=${apiKey} bash`;
}

function fullDefenceNote(os: OS) {
  if (os === "windows") {
    return "On Windows you get device discovery, latency, port scans and bandwidth. Run PowerShell as Administrator to also block attackers with Windows Firewall. Attack detection (packet capture) needs Linux.";
  }
  if (os === "mac") {
    return "Attack detection and blocking need Linux. On macOS you get device discovery, latency, port scans and bandwidth.";
  }
  return null;
}

/** Full setup guide with OS tabs. */
export function AgentSetup({ origin, apiKey }: { origin: string; apiKey: string }) {
  const [os, setOs] = useState<OS>("linux");
  const cmd = installCommand(os, origin, apiKey);
  const sudoCmd = "sudo -E ~/netwatch-agent/start.sh";
  const defNote = fullDefenceNote(os);

  return (
    <div className="space-y-5">
      {/* OS tabs */}
      <div className="inline-flex max-w-full overflow-x-auto rounded-lg border border-line bg-panel p-0.5">
        {OS_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setOs(t.id)}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              os === t.id ? "bg-panel-2 text-fg" : "text-muted hover:text-fg"
            }`}
          >
            <t.icon className="size-3.5 shrink-0" strokeWidth={1.75} />
            {t.label}
          </button>
        ))}
      </div>

      <ol className="space-y-4">
        <li className="flex gap-3 sm:gap-4">
          <StepNum n={1} />
          <div className="min-w-0 flex-1 pt-1">
            <StepTitle icon={Terminal}>Run one command</StepTitle>
            <p className="mb-3 text-[13px] text-muted">
              {os === "windows" ? (
                <>Open <span className="mono">PowerShell</span> on a Windows PC on the network you want to watch and paste this. It downloads the agent, sets it up and starts monitoring. Needs <span className="mono">Python 3</span>.</>
              ) : (
                <>Paste this into a terminal on a {os === "mac" ? "Mac" : "Linux machine"} on the network you want to watch. It downloads the agent, sets it up and starts monitoring. Needs <span className="mono">python3</span> and <span className="mono">curl</span>.</>
              )}
            </p>
            <CopyBox text={cmd} />
          </div>
        </li>

        <li className="flex gap-3 sm:gap-4">
          <StepNum n={2} />
          <div className="min-w-0 flex-1 pt-1">
            <StepTitle icon={Shield}>{os === "linux" ? "Unlock full defence (optional)" : "Full defence"}</StepTitle>
            {defNote ? (
              <p className="text-[13px] text-muted">{defNote}</p>
            ) : (
              <>
                <p className="mb-3 text-[13px] text-muted">
                  Re-run with <span className="mono">sudo</span> to enable packet capture, per-device bandwidth, live
                  attack detection and the ability to block attackers.
                </p>
                <CopyBox text={sudoCmd} />
              </>
            )}
          </div>
        </li>

        <li className="flex gap-3 sm:gap-4">
          <StepNum n={3} />
          <div className="min-w-0 flex-1 pt-1">
            <StepTitle icon={Eye}>Watch it here</StepTitle>
            <p className="text-[13px] text-muted">
              Within a few seconds your devices, charts and alerts appear on this dashboard. Leave the agent running to
              keep it live.
            </p>
          </div>
        </li>
      </ol>

      <details className="rounded-lg border border-line px-4 py-3 text-xs">
        <summary className="cursor-pointer text-muted hover:text-fg">Server URL and API key (for manual setup)</summary>
        <div className="mt-3 space-y-2">
          <div>
            <div className="label">Server URL</div>
            <div className="mono rounded-lg bg-panel-2 px-3 py-2">{origin}</div>
          </div>
          <div>
            <div className="label">Agent API key</div>
            <SecretField value={apiKey} />
          </div>
        </div>
      </details>
    </div>
  );
}

function StepNum({ n }: { n: number }) {
  return (
    <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-panel-2 text-[13px] font-semibold tabular-nums">
      {n}
    </div>
  );
}
function StepTitle({ icon: Icon, children }: { icon: typeof Monitor; children: ReactNode }) {
  return (
    <div className="mb-2 flex items-center gap-2 text-[14px] font-medium">
      <Icon className="size-4 text-muted" strokeWidth={1.75} />
      {children}
    </div>
  );
}

/** Compact banner shown on the Overview while no agent has connected. */
export function AgentBanner({ origin, apiKey }: { origin: string; apiKey: string }) {
  const [os, setOs] = useState<OS>("linux");
  const cmd = installCommand(os, origin, apiKey);
  return (
    <div className="card border-accent/30 bg-accent-soft/40 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent">
          <Terminal className="size-4.5" strokeWidth={1.75} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[15px] font-semibold">Connect your network to start monitoring</h3>
            <div className="inline-flex rounded-md border border-line bg-panel p-0.5">
              {OS_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setOs(t.id)}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium ${os === t.id ? "bg-panel-2 text-fg" : "text-muted hover:text-fg"}`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <p className="mt-1 mb-3 text-[13px] text-muted">
            No agent is sending data yet. Run this on a machine on the network you want to watch
            {os === "windows" ? " (PowerShell)" : ""} — devices, charts and alerts will appear here within seconds.
          </p>
          <CopyBox text={cmd} />
          <a href="/dashboard/setup" className="mt-3 inline-block text-xs font-medium text-accent hover:underline">
            Full setup guide →
          </a>
        </div>
      </div>
    </div>
  );
}
