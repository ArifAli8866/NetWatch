"use client";

import { useActionState } from "react";
import { loginAction } from "@/app/actions";

export function LoginForm() {
  const [state, action, pending] = useActionState(loginAction, undefined);
  return (
    <form action={action} className="space-y-4">
      <div>
        <label className="label" htmlFor="email">Email</label>
        <input id="email" name="email" type="email" required autoComplete="username" className="input" placeholder="admin@netwatch.local" defaultValue={state?.email} />
      </div>
      <div>
        <label className="label" htmlFor="password">Password</label>
        <input id="password" name="password" type="password" required autoComplete="current-password" className="input" autoFocus={Boolean(state?.error)} />
      </div>
      {state?.error ? <p className="text-[13px] text-bad">{state.error}</p> : null}
      <button className="btn btn-primary w-full py-2" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
      <p className="text-center text-[13px] text-muted">
        No account?{" "}
        <a href="/signup" className="font-medium text-accent hover:underline">Create one</a>
      </p>
    </form>
  );
}
