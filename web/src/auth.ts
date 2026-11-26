import NextAuth, { type DefaultSession } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";

declare module "next-auth" {
  interface Session {
    user: { role: "admin" | "viewer" } & DefaultSession["user"];
  }
  interface User {
    role?: "admin" | "viewer";
  }
}

const creds = z.object({ email: z.string().email(), password: z.string().min(1) });

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  session: { strategy: "jwt", maxAge: 60 * 60 * 12 },
  pages: { signIn: "/login" },
  logger: {
    error(e) {
      if (e.name === "CredentialsSignin") return; // wrong password: not a server error
      console.error("[auth]", e);
    },
  },
  providers: [
    Credentials({
      credentials: { email: {}, password: {} },
      authorize: async (raw) => {
        const parsed = creds.safeParse(raw);
        if (!parsed.success) return null;
        const db = await getDb();
        const [u] = await db
          .select()
          .from(schema.users)
          .where(eq(schema.users.email, parsed.data.email.toLowerCase()));
        if (!u || !(await bcrypt.compare(parsed.data.password, u.passwordHash))) return null;
        return { id: String(u.id), name: u.name, email: u.email, role: u.role as "admin" | "viewer" };
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) token.role = user.role;
      return token;
    },
    session({ session, token }) {
      session.user.role = (token.role as "admin" | "viewer") ?? "viewer";
      if (token.sub) session.user.id = token.sub;
      return session;
    },
  },
});
