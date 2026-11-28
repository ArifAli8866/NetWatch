import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { AuthShell } from "@/components/auth-shell";
import { SignupForm } from "./form";

export const metadata = { title: "Create account" };

export default async function SignupPage() {
  const session = await auth();
  if (session?.user) redirect("/dashboard");
  return (
    <AuthShell
      title="Create your account"
      subtitle="Monitor and defend your network in minutes."
      footer={
        <>
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-accent hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <SignupForm />
    </AuthShell>
  );
}
