import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { Logo } from "@/components/sidebar";

/** Centered, Apple-style auth layout shared by sign-in and sign-up. */
export function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <main className="relative flex min-h-[100dvh] flex-col px-4">
      <div className="pointer-events-none absolute inset-x-0 top-0 -z-10 flex justify-center">
        <div className="h-[420px] w-[720px] rounded-full bg-[radial-gradient(closest-side,rgba(10,132,255,0.16),transparent)] blur-2xl" />
      </div>
      <div className="mx-auto w-full max-w-6xl pt-5">
        <Link href="/" className="inline-flex items-center gap-1 text-[13px] text-muted hover:text-fg">
          <ChevronLeft className="size-4" /> Home
        </Link>
      </div>
      <div className="flex flex-1 items-center justify-center py-10">
        <div className="animate-rise w-full max-w-[380px]">
          <div className="mb-7 flex flex-col items-center text-center">
            <Logo size={52} />
            <h1 className="mt-5 text-[26px] font-semibold tracking-[-0.025em]">{title}</h1>
            <p className="mt-1.5 text-[14.5px] text-muted">{subtitle}</p>
          </div>
          <div className="card p-5 sm:p-7" style={{ boxShadow: "var(--shadow)" }}>
            {children}
          </div>
          <div className="mt-5 text-center text-[13.5px] text-muted">{footer}</div>
        </div>
      </div>
      <p className="pb-6 text-center text-xs text-subtle">CN Lab · Group 10 · FAST NUCES Peshawar</p>
    </main>
  );
}
