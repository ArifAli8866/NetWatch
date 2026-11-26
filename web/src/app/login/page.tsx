import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { Logo } from "@/components/sidebar";
import { LoginForm } from "./form";

export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  const session = await auth();
  if (session?.user) redirect("/dashboard");
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo />
          <h1 className="mt-4 text-xl font-semibold tracking-tight">Sign in to NetWatch</h1>
          <p className="mt-1 text-sm text-muted">Network monitoring and defence dashboard</p>
        </div>
        <div className="card p-6">
          <LoginForm />
        </div>
        <p className="mt-6 text-center text-xs text-subtle">CN Lab · Group 10 · FAST NUCES Peshawar</p>
      </div>
    </main>
  );
}
