import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { version } from "../../../../package.json";

export async function GET() {
  const startedAt = performance.now();
  let dbStatus: "up" | "down" = "up";

  try {
    const db = await getDb();
    await db.execute(sql`select 1`);
  } catch {
    dbStatus = "down";
  }

  const ok = dbStatus === "up";
  return NextResponse.json(
    {
      ok,
      db: dbStatus,
      latencyMs: Math.round(performance.now() - startedAt),
      version,
      time: new Date().toISOString(),
    },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
