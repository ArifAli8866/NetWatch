"use client";

import { useSyncExternalStore } from "react";

const noop = () => () => {};

function greetingNow() {
  const d = new Date();
  const h = d.getHours();
  const hello = h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  return `${hello}|${d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}`;
}

/** "Good evening, Arif" + today's date, using the viewer's local clock. */
export function Greeting({ name }: { name: string }) {
  const snap = useSyncExternalStore(noop, greetingNow, () => null);
  const [hello, date] = snap ? snap.split("|") : [null, null];
  const first = name.split(" ")[0] || name;
  return (
    <div className="min-w-0">
      <div className="text-[12.5px] font-medium text-muted sm:text-[13px]">{date ?? "\u00a0"}</div>
      <h1 className="mt-0.5 text-[22px] leading-tight font-semibold tracking-[-0.022em] sm:text-[26px] lg:text-[28px]">
        {hello ? `${hello}, ${first}` : `Welcome, ${first}`}
      </h1>
    </div>
  );
}
