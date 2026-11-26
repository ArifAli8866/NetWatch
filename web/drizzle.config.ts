import { defineConfig } from "drizzle-kit";

// Used for `npx drizzle-kit push` / `generate` against Neon.
// The app also creates the tables itself on first start (see src/lib/db/bootstrap.ts).
export default defineConfig({
  schema: "./src/lib/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
});
