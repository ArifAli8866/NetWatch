import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { auth } from "@/auth";
import { getDb, schema } from "@/lib/db";

/** Lightweight device list for the ⌘K command palette. */
export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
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
    .limit(500);
  return NextResponse.json({ devices: rows });
}
