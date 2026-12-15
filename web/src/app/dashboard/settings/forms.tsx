"use client";

import { useActionState } from "react";
import { changePassword } from "@/app/actions";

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
