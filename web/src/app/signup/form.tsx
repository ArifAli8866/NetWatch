"use client";

import { useActionState } from "react";
import { signupAction } from "@/app/actions";

export function SignupForm() {
  const [state, action, pending] = useActionState(signupAction, undefined);
  return (
    <form action={action} className="space-y-4">
      <div>
        <label className="label" htmlFor="name">Name</label>
        <input id="name" name="name" required autoComplete="name" className="input" placeholder="Your name" />
      </div>
      <div>
        <label className="label" htmlFor="email">Email</label>
        <input id="email" name="email" type="email" required autoComplete="email" className="input" placeholder="you@example.com" defaultValue={state?.email} />
      </div>
      <div>
        <label className="label" htmlFor="password">Password</label>
        <input id="password" name="password" type="password" required minLength={8} autoComplete="new-password" className="input" placeholder="At least 8 characters" />
      </div>
      {state?.error ? <p className="text-[13px] text-bad">{state.error}</p> : null}
      <button className="btn btn-primary w-full py-2.5 text-[14px]" disabled={pending}>
        {pending ? "Creating…" : "Create account"}
      </button>
      <p className="text-center text-xs text-subtle">Your workspace is private: only you see and control your network.</p>
    </form>
  );
}
