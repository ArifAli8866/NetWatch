"use client";

import { useState, useTransition, type ReactNode } from "react";

export function ActionButton({
  action,
  children,
  confirm,
  className = "btn",
  title,
}: {
  action: () => Promise<unknown>;
  children: ReactNode;
  confirm?: string;
  className?: string;
  title?: string;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-start">
      <button
        type="button"
        title={title}
        className={className}
        disabled={pending}
        onClick={() => {
          if (confirm && !window.confirm(confirm)) return;
          setError(null);
          start(async () => {
            try {
              await action();
            } catch (e) {
              if (
                typeof e === "object" &&
                e !== null &&
                "digest" in e &&
                typeof (e as { digest?: unknown }).digest === "string" &&
                (e as { digest: string }).digest.startsWith("NEXT_REDIRECT")
              ) {
                throw e;
              }
              setError(e instanceof Error ? e.message : "Failed");
            }
          });
        }}
      >
        {pending ? <span className="size-3 animate-spin rounded-full border-2 border-current border-t-transparent" /> : null}
        {children}
      </button>
      {error ? <span className="mt-1 text-xs text-bad">{error}</span> : null}
    </span>
  );
}
