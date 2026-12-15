import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { auth } from "@/auth";
import { getDb, schema } from "@/lib/db";

const MAX_EXPORT_ROWS = 10_000;

const csv = (rows: Record<string, unknown>[]) => {
  if (!rows.length) return "";
  const cols = Object.keys(rows[0]).filter((c) => c !== "userId");
  const esc = (v: unknown) => {
    let s = v instanceof Date ? v.toISOString() : v == null ? "" : String(v);
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n");
};

export async function GET(_req: Request, ctx: RouteContext<"/api/export/[kind]">) {
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });
  const { kind } = await ctx.params;
  const uid = Number(session.user.id);
  try {
    const db = await getDb();
    const weekAgo = new Date(Date.now() - 7 * 86400_000);
    let rows: Record<string, unknown>[];
    switch (kind) {
      case "devices":
        rows = await db.select().from(schema.devices).where(eq(schema.devices.userId, uid)).orderBy(schema.devices.ip).limit(MAX_EXPORT_ROWS);
        break;
      case "alerts":
        rows = await db.select().from(schema.alerts).where(eq(schema.alerts.userId, uid)).orderBy(desc(schema.alerts.ts)).limit(MAX_EXPORT_ROWS);
        break;
      case "latency":
        rows = await db.select().from(schema.latencySamples).where(and(eq(schema.latencySamples.userId, uid), gte(schema.latencySamples.ts, weekAgo))).orderBy(desc(schema.latencySamples.ts)).limit(MAX_EXPORT_ROWS);
        break;
      case "bandwidth":
        rows = await db.select().from(schema.bandwidthSamples).where(and(eq(schema.bandwidthSamples.userId, uid), gte(schema.bandwidthSamples.ts, weekAgo))).orderBy(desc(schema.bandwidthSamples.ts)).limit(MAX_EXPORT_ROWS);
        break;
      case "ports":
        {
          const mine = (await db.select({ id: schema.devices.id }).from(schema.devices).where(eq(schema.devices.userId, uid))).map((d) => d.id);
          rows = mine.length
            ? await db.select().from(schema.portScans).where(inArray(schema.portScans.deviceId, mine)).orderBy(schema.portScans.deviceId, schema.portScans.port).limit(MAX_EXPORT_ROWS)
            : [];
        }
        break;
      default:
        return new Response("Unknown export", { status: 404 });
    }
    return new Response(csv(rows), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="netwatch-${kind}-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    });
  } catch (e) {
    console.error("[netwatch] export failed:", e);
    return new Response("Export failed", { status: 500 });
  }
}
