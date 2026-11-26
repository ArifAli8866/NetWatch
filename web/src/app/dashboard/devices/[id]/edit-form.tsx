"use client";

import { useActionState } from "react";
import { updateDevice } from "@/app/actions";

export function EditDeviceForm({ id, name, tags }: { id: number; name: string; tags: string }) {
  const [state, action, pending] = useActionState(updateDevice, undefined);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <div>
        <label className="label" htmlFor="name">Custom name</label>
        <input id="name" name="name" defaultValue={name} className="input" placeholder="e.g. Lab printer" />
      </div>
      <div>
        <label className="label" htmlFor="tags">Tags (comma separated)</label>
        <input id="tags" name="tags" defaultValue={tags} className="input" placeholder="printer, lab-2" />
      </div>
      <div className="flex items-center gap-3">
        <button className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
        {state?.ok ? <span className="text-xs text-ok">{state.ok}</span> : null}
        {state?.error ? <span className="text-xs text-bad">{state.error}</span> : null}
      </div>
    </form>
  );
}
