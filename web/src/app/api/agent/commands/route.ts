import { NextResponse } from "next/server";
import { and, eq, inArray, asc } from "drizzle-orm";
import { z } from "zod";
import { verifyAgent } from "@/lib/agent-auth";
import { getDb, schema } from "@/lib/db";
import { setSetting } from "@/lib/settings";

/** Agent collects pending commands (block, unblock, ARP protection, tools). */
export async function GET(req: Request) {
  const auth = await verifyAgent(req, "");
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: 401 });
  const db = await getDb();
  const pending = await db
    .select()
    .from(schema.actions)
    .where(and(eq(schema.actions.userId, auth.uid), eq(schema.actions.status, "pending")))
    .orderBy(asc(schema.actions.id))
    .limit(20);
  if (pending.length) {
    await db
      .update(schema.actions)
      .set({ status: "running" })
      .where(inArray(schema.actions.id, pending.map((p) => p.id)));
  }
  return NextResponse.json({
    commands: pending.map((p) => ({ id: p.id, type: p.type, target: p.target, params: p.params })),
  });
}

const resultSchema = z.object({
  id: z.number().int().positive(),
  ok: z.boolean(),
  result: z.unknown().optional(),
});

/** Agent reports the result of a command. */
export async function POST(req: Request) {
  const raw = await req.text();
  const auth = await verifyAgent(req, raw);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: 401 });
  let json: unknown;
  try {
    json = JSON.parse(raw || "{}");
  } catch {
    return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
  }
  const parsed = resultSchema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: "invalid payload" }, { status: 400 });
  const { id, ok, result } = parsed.data;
  const db = await getDb();
  const [action] = await db
    .update(schema.actions)
    .set({ status: ok ? "done" : "failed", result: (result ?? null) as object | null, completedAt: new Date() })
    .where(and(eq(schema.actions.id, id), eq(schema.actions.userId, auth.uid), inArray(schema.actions.status, ["pending", "running"])))
    .returning();
  if (!action) return NextResponse.json({ error: "unknown or already finished command" }, { status: 404 });

  if (ok && action.target) {
    if (action.type === "block" || action.type === "unblock") {
      await db
        .update(schema.devices)
        .set({ blocked: action.type === "block" })
        .where(and(eq(schema.devices.userId, auth.uid), eq(schema.devices.ip, action.target)));
    }
    if (action.type === "arp_protect" || action.type === "arp_unprotect") {
      const r = (result ?? {}) as { mac?: string };
      await setSetting("arp_protection", {
        enabled: action.type === "arp_protect",
        gateway_ip: action.target,
        mac: r.mac ?? null,
        updatedAt: new Date().toISOString(),
      }, auth.uid);
    }
  }
  return NextResponse.json({ ok: true });
}
