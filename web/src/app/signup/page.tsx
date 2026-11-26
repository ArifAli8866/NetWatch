import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { Logo } from "@/components/sidebar";
import { SignupForm } from "./form";

export const metadata = { title: "Create account" };

export default async function SignupPage() {
  const session = await auth();
  if (session?.user) redirect("/dashboard");
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo />
          <h1 className="mt-4 text-xl font-semibold tracking-tight">Create your NetWatch account</h1>
          <p className="mt-1 text-sm text-muted">Monitor and defend a local network</p>
        </div>
        <div className="card p-6">
          <SignupForm />
        </div>
        <p className="mt-4 text-center text-[13px] text-muted">
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-accent hover:underline">Sign in</Link>
        </p>
        <p className="mt-6 text-center text-xs text-subtle">CN Lab · Group 10 · FAST NUCES Peshawar</p>
      </div>
    </main>
  );
}
