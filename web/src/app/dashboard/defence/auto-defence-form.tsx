"use client";

import { useActionState } from "react";
import { ALERT_LABELS } from "@/lib/net";
import { AUTO_DEFENCE_TYPES, BLOCK_DURATIONS, type AutoDefencePolicy } from "@/lib/defence-policy";
import { updateAutoDefenceAction } from "@/app/actions";

export function AutoDefenceForm({ initial }: { initial: AutoDefencePolicy }) {
  const [state, action, pending] = useActionState(updateAutoDefenceAction, undefined);

  return (
    <form action={action} className="mt-3 space-y-3">
      <label className="flex cursor-pointer items-center justify-between rounded-xl bg-panel-2/75 px-3 py-2 text-xs">
        <span className="font-medium text-fg">Auto-quarantine high/critical attackers</span>
        <input
          type="checkbox"
          name="enabled"
          defaultChecked={initial.enabled}
          className="size-4 accent-[var(--accent)]"
        />
      </label>

      <div>
        <label className="label" htmlFor="auto-dur">Default quarantine duration</label>
        <select id="auto-dur" name="durationMinutes" defaultValue={String(initial.durationMinutes)} className="input py-1.5 text-xs">
          {BLOCK_DURATIONS.filter((d) => d.minutes > 0).map((d) => (
            <option key={d.minutes} value={d.minutes}>{d.label}</option>
          ))}
        </select>
      </div>

      <div>
        <div className="label">Trigger rules</div>
        <div className="flex flex-wrap gap-2">
          {AUTO_DEFENCE_TYPES.map((t) => (
            <label key={t} className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-panel-2 px-2.5 py-1 text-[11px] text-fg">
              <input
                type="checkbox"
                name="types"
                value={t}
                defaultChecked={initial.types.includes(t)}
                className="size-3 accent-[var(--accent)]"
              />
              <span>{ALERT_LABELS[t] ?? t}</span>
            </label>
          ))}
        </div>
      </div>

      <button className="btn w-full justify-center text-xs" disabled={pending}>
        {pending ? "Saving…" : "Save playbook"}
      </button>
      {state?.error ? <p className="text-xs text-bad" aria-live="polite">{state.error}</p> : null}
      {state?.ok ? <p className="text-xs text-ok" aria-live="polite">{state.ok}</p> : null}
    </form>
  );
}
