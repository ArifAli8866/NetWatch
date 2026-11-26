"use client";

import { useState } from "react";
import { Copy, Check, Terminal, Shield, Eye } from "lucide-react";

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

function SecretField({ value }: { value: string }) {
  const [show, setShow] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-1 rounded-lg bg-panel-2 py-1 pr-1 pl-3">
      <span className="mono flex-1 truncate">{show ? value : "•".repeat(28)}</span>
      <button type="button" className="btn btn-ghost px-2" onClick={() => setShow(!show)} aria-label={show ? "Hide" : "Show"}>
        <Eye className="size-3.5" />
      </button>
      <button
        type="button"
        className="btn btn-ghost px-2"
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
        aria-label="Copy key"
      >
        {copied ? <span className="text-xs">Copied</span> : <Copy className="size-3.5" />}
      </button>
    </div>
  );
}

/** Full setup guide: three steps to get the agent running. */
export function AgentSetup({ origin, apiKey }: { origin: string; apiKey: string }) {
  const oneLiner = `curl -fsSL ${origin}/install.sh | NETWATCH_API_KEY=${apiKey} bash`;
  const sudoCmd = `sudo -E ~/netwatch-agent/start.sh`;
  const steps = [
    {
      icon: Terminal,
      title: "Run one command",
      body: (
        <>
          <p className="mb-3 text-[13px] text-muted">
            Paste this into a terminal on a Linux machine connected to the network you want to watch. It downloads the
            agent, sets it up and starts monitoring. Needs <span className="mono">python3</span> and{" "}
            <span className="mono">curl</span>.
          </p>
          <CopyBox text={oneLiner} />
        </>
      ),
    },
    {
      icon: Shield,
      title: "Unlock full defence (optional)",
      body: (
        <>
          <p className="mb-3 text-[13px] text-muted">
            Re-run with <span className="mono">sudo</span> to enable packet capture, per-device bandwidth, live attack
            detection and the ability to block attackers.
          </p>
          <CopyBox text={sudoCmd} />
        </>
      ),
    },
    {
      icon: Eye,
      title: "Watch it here",
      body: (
        <p className="text-[13px] text-muted">
          Within a few seconds your devices, charts and alerts appear on this dashboard. Leave the agent running to keep
          it live.
        </p>
      ),
    },
  ];
  return (
    <div className="space-y-5">
      <ol className="space-y-4">
        {steps.map((s, i) => (
          <li key={i} className="flex gap-4">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-panel-2 text-[13px] font-semibold tabular-nums">
              {i + 1}
            </div>
            <div className="min-w-0 flex-1 pt-1">
              <div className="mb-2 flex items-center gap-2 text-[14px] font-medium">
                <s.icon className="size-4 text-muted" strokeWidth={1.75} />
                {s.title}
              </div>
              {s.body}
            </div>
          </li>
        ))}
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

/** Compact banner shown on the Overview while no agent has connected. */
export function AgentBanner({ origin, apiKey }: { origin: string; apiKey: string }) {
  const oneLiner = `curl -fsSL ${origin}/install.sh | NETWATCH_API_KEY=${apiKey} bash`;
  return (
    <div className="card border-accent/30 bg-accent-soft/40 p-5">
      <div className="flex items-start gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent">
          <Terminal className="size-4.5" strokeWidth={1.75} />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-semibold">Connect your network to start monitoring</h3>
          <p className="mt-1 mb-3 text-[13px] text-muted">
            No agent is sending data yet. Run this one command on a Linux machine on the network you want to watch —
            devices, charts and alerts will appear here within seconds.
          </p>
          <CopyBox text={oneLiner} />
          <a href="/dashboard/setup" className="mt-3 inline-block text-xs font-medium text-accent hover:underline">
            Full setup guide →
          </a>
        </div>
      </div>
    </div>
  );
}
