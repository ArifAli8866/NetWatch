"use client";

import { useSyncExternalStore } from "react";
import { Sun, Moon, Monitor } from "lucide-react";

type Theme = "light" | "dark" | "system";
const KEY = "nw-theme";
const EVENT = "nw-theme-change";

function read(): Theme {
  const t = document.documentElement.getAttribute("data-theme");
  return t === "light" || t === "dark" ? t : "system";
}
function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

function choose(t: Theme) {
  const root = document.documentElement;
  if (t === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", t);
  try {
    if (t === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, t);
  } catch {}
  window.dispatchEvent(new Event(EVENT));
}

const OPTIONS: { id: Theme; icon: typeof Sun; label: string }[] = [
  { id: "light", icon: Sun, label: "Light" },
  { id: "system", icon: Monitor, label: "System" },
  { id: "dark", icon: Moon, label: "Dark" },
];

/** Apple-style three-way segmented theme switch. */
export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const theme = useSyncExternalStore<Theme>(subscribe, read, () => "system");

  return (
    <div role="radiogroup" aria-label="Theme" className="relative inline-flex w-full rounded-full bg-panel-2 p-0.5">
      {OPTIONS.map(({ id, icon: Icon, label }) => {
        const active = theme === id;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={label}
            title={label}
            onClick={() => choose(id)}
            className={`relative flex flex-1 items-center justify-center gap-1.5 rounded-full py-1 text-[11.5px] font-medium transition-all duration-200 ${
              active ? "bg-panel text-fg shadow-sm" : "text-muted hover:text-fg"
            }`}
          >
            <Icon className="size-3.5" strokeWidth={2} />
            {compact ? null : <span>{label}</span>}
          </button>
        );
      })}
    </div>
  );
}
