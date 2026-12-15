import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { rollup } from "@/lib/maintenance";

function safeTokenMatch(provided: string | null, expected: string) {
  const a = Buffer.from(provided ?? "");
  const b = Buffer.from(`Bearer ${expected}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Called daily by Vercel Cron (see vercel.json). Vercel sends
// `Authorization: Bearer $CRON_SECRET` when CRON_SECRET is set.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization");
  if (secret ? !safeTokenMatch(authHeader, secret) : process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    await rollup();
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[netwatch] cron rollup failed:", e);
    return NextResponse.json({ error: "rollup failed" }, { status: 500 });
  }
}
