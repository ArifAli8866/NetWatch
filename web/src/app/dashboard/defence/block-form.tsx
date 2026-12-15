"use client";

import { useActionState } from "react";
import { BLOCK_DURATIONS } from "@/lib/defence-policy";
import { blockFromForm } from "@/app/actions";

export function BlockForm() {
  const [state, action, pending] = useActionState(blockFromForm, undefined);
  return (
    <form action={action} className="mt-4 space-y-2">
      <div className="grid grid-cols-1 gap-2 sm:flex sm:items-center">
        <input
          name="ip"
          required
          placeholder="192.168.1.66"
          className="input mono min-w-0 w-full py-1.5 sm:flex-1"
          aria-label="IP address to block"
        />
        <div className="flex items-center gap-2">
          <select name="duration" defaultValue="0" aria-label="Block duration" className="input min-w-0 flex-1 py-1.5 text-xs sm:w-28 sm:flex-none">
            {BLOCK_DURATIONS.map((d) => (
              <option key={d.minutes} value={d.minutes}>{d.label}</option>
            ))}
          </select>
          <button className="btn btn-danger shrink-0" disabled={pending}>Block</button>
        </div>
      </div>
      {state?.error || state?.ok ? (
        <p className={`text-xs ${state.error ? "text-bad" : "text-ok"}`} aria-live="polite">{state.error ?? state.ok}</p>
      ) : null}
    </form>
  );
}
