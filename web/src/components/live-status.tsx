"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Radio } from "lucide-react";

/** Top-bar status: agent pill + a ticking "updated Ns ago" that resets on every refresh. */
export function LiveStatus({
  online,
  detail,
  checkedAt,
  simulated,
}: {
  online: boolean;
  detail: string | null;
  checkedAt: number;
  simulated?: boolean;
}) {
  const [now, setNow] = useState(checkedAt);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const secs = Math.max(0, Math.round((now - checkedAt) / 1000));

  return (
    <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium ${
            online ? "bg-ok-soft text-ok" : "bg-panel-2 text-muted"
          }`}
        >
          <span className="relative flex size-1.5">
            {online ? <span className="absolute inset-0 animate-ping rounded-full bg-ok opacity-60" /> : null}
            <span className={`relative size-1.5 rounded-full ${online ? "bg-ok" : "bg-subtle"}`} />
          </span>
          {online ? "Agent online" : "Agent offline"}
        </span>
        {detail ? <span className="hidden truncate text-xs text-muted md:inline">{detail}</span> : null}
        {simulated ? <span className="pill bg-warn-soft text-warn">simulation</span> : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {online ? (
          <>
            <span className="inline-flex items-center gap-1 text-[11.5px] text-subtle sm:hidden">
              <Radio className="size-3" strokeWidth={2} />
              {secs < 2 ? "just now" : `${secs}s`}
            </span>
            <span className="hidden items-center gap-1.5 text-xs text-subtle sm:inline-flex">
              <Radio className="size-3.5" strokeWidth={2} />
              Live · updated {secs < 2 ? "just now" : `${secs}s ago`}
            </span>
          </>
        ) : (
          <Link href="/dashboard/setup" className="btn btn-primary py-1 text-xs">
            Connect agent
          </Link>
        )}
      </div>
    </div>
  );
}
