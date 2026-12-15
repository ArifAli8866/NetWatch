import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { auth } from "@/auth";
import { getDb, schema } from "@/lib/db";

/** Lightweight device list for the ⌘K command palette. */
export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const db = await getDb();
    const rows = await db
      .select({
        id: schema.devices.id,
        ip: schema.devices.ip,
        mac: schema.devices.mac,
        name: schema.devices.name,
        hostname: schema.devices.hostname,
        vendor: schema.devices.vendor,
        isGateway: schema.devices.isGateway,
        status: schema.devices.status,
      })
      .from(schema.devices)
      .where(eq(schema.devices.userId, Number(session.user.id)))
      .orderBy(desc(schema.devices.isGateway), schema.devices.ip)
      .limit(500);
    return NextResponse.json({ devices: rows });
  } catch (e) {
    console.error("[netwatch] search failed:", e);
    return NextResponse.json({ error: "search failed" }, { status: 500 });
  }
}
