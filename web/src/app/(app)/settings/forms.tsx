"use client";

import { useActionState, useState } from "react";
import { Copy, Eye, EyeOff } from "lucide-react";
import { changePassword, createUser } from "@/app/actions";

export function SecretField({ value }: { value: string }) {
  const [show, setShow] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-1 rounded-lg bg-panel-2 py-1 pr-1 pl-3">
      <span className="mono flex-1 truncate">{show ? value : "•".repeat(32)}</span>
      <button type="button" className="btn btn-ghost px-2" onClick={() => setShow(!show)} aria-label={show ? "Hide key" : "Show key"}>
        {show ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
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

export function NewUserForm() {
  const [state, action, pending] = useActionState(createUser, undefined);
  return (
    <form action={action} className="space-y-2.5">
      <input name="name" required placeholder="Name" className="input py-1.5" />
      <input name="email" type="email" required placeholder="Email" className="input py-1.5" />
      <input name="password" type="password" required minLength={8} placeholder="Password (8+ characters)" className="input py-1.5" />
      <select name="role" className="input py-1.5" defaultValue="viewer">
        <option value="viewer">Viewer — read only</option>
        <option value="admin">Administrator</option>
      </select>
      <button className="btn btn-primary w-full" disabled={pending}>Add user</button>
      {state?.error ? <p className="text-xs text-bad">{state.error}</p> : null}
      {state?.ok ? <p className="text-xs text-ok">{state.ok}</p> : null}
    </form>
  );
}

export function PasswordForm() {
  const [state, action, pending] = useActionState(changePassword, undefined);
  return (
    <form action={action} className="space-y-2.5">
      <input name="current" type="password" required placeholder="Current password" className="input py-1.5" />
      <input name="next" type="password" required minLength={8} placeholder="New password" className="input py-1.5" />
      <button className="btn" disabled={pending}>Change password</button>
      {state?.error ? <p className="text-xs text-bad">{state.error}</p> : null}
      {state?.ok ? <p className="text-xs text-ok">{state.ok}</p> : null}
    </form>
  );
}

export function InstallBlock({ origin, apiKey }: { origin: string; apiKey: string }) {
  const oneLiner = `curl -fsSL ${origin}/install.sh | NETWATCH_API_KEY=${apiKey} bash`;
  const sudoCmd = `sudo -E ~/netwatch-agent/start.sh`;
  return (
    <div className="space-y-4">
      <div>
        <div className="label">1 · Install &amp; run the agent (one command)</div>
        <CopyBox text={oneLiner} />
        <p className="mt-1.5 text-xs text-muted">
          Run this in a terminal on a Linux machine connected to the network you want to watch. It downloads the agent,
          sets it up and starts monitoring. Needs <span className="mono">python3</span> and <span className="mono">curl</span>.
        </p>
      </div>
      <div>
        <div className="label">2 · For full features (attack detection &amp; blocking)</div>
        <CopyBox text={sudoCmd} />
        <p className="mt-1.5 text-xs text-muted">
          Re-run with <span className="mono">sudo</span> to enable packet capture, per-device bandwidth and the ability to block attackers.
        </p>
      </div>
      <details className="text-xs">
        <summary className="cursor-pointer text-muted hover:text-fg">Server URL and API key</summary>
        <div className="mt-2 space-y-2">
          <div><div className="label">Server URL</div><div className="mono rounded-lg bg-panel-2 px-3 py-2">{origin}</div></div>
          <div><div className="label">Agent API key</div><SecretField value={apiKey} /></div>
        </div>
      </details>
    </div>
  );
}

function CopyBox({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-stretch gap-1.5">
      <code className="min-w-0 flex-1 overflow-x-auto rounded-lg bg-panel-2 px-3 py-2 font-mono text-xs leading-relaxed whitespace-nowrap">{text}</code>
      <button
        type="button"
        className="btn shrink-0 px-2.5"
        onClick={async () => { try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch {} }}
        aria-label="Copy command"
      >
        {copied ? <span className="text-xs">Copied</span> : <Copy className="size-3.5" />}
      </button>
    </div>
  );
}
