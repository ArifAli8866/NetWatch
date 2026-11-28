"use client";

import { useActionState, useState } from "react";
import { Copy, Eye, EyeOff } from "lucide-react";
import { changePassword } from "@/app/actions";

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
