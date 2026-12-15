import { NextResponse } from "next/server";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { verifyAgent } from "@/lib/agent-auth";
import { getDb, schema } from "@/lib/db";
import { setSetting } from "@/lib/settings";

/** Agent collects pending commands (block, unblock, ARP protection, tools). */
export async function GET(req: Request) {
  const auth = await verifyAgent(req, "");
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: 401 });
  try {
    const db = await getDb();
    const res = await db.execute(sql`
      update actions
      set status = 'running'
      where id in (
        select id from actions
        where user_id = ${auth.uid} and status = 'pending'
        order by id asc
        limit 20
        for update skip locked
      )
      returning id, type, target, params`);
    const rows = res.rows as { id: number; type: string; target: string | null; params: unknown }[];
    rows.sort((a, b) => Number(a.id) - Number(b.id));
    return NextResponse.json({
      commands: rows.map((p) => ({ id: Number(p.id), type: p.type, target: p.target, params: p.params })),
    });
  } catch (e) {
    console.error("[netwatch] get commands failed:", e);
    return NextResponse.json({ error: "failed to fetch commands" }, { status: 500 });
  }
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
  try {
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
  } catch (e) {
    console.error("[netwatch] report command failed:", e);
    return NextResponse.json({ error: "failed to save command result" }, { status: 500 });
  }
}
