"use client";

import { useActionState } from "react";
import { blockFromForm } from "@/app/actions";

export function BlockForm() {
  const [state, action, pending] = useActionState(blockFromForm, undefined);
  return (
    <form action={action} className="mt-4">
      <div className="flex gap-2">
        <input name="ip" required placeholder="192.168.1.66" className="input mono py-1.5" aria-label="IP address to block" />
        <button className="btn btn-danger shrink-0" disabled={pending}>Block</button>
      </div>
      {state?.error || state?.ok ? (
        <p className={`mt-2 text-xs ${state.error ? "text-bad" : "text-ok"}`} aria-live="polite">{state.error ?? state.ok}</p>
      ) : null}
    </form>
  );
}
