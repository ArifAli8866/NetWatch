import { NextResponse } from "next/server";
import { verifyAgent } from "@/lib/agent-auth";
import { ingest, payloadSchema } from "@/lib/ingest";

/** Agent uploads a batch of results (devices, latency, ports, bandwidth, alerts). */
export async function POST(req: Request) {
  const raw = await req.text();
  const auth = await verifyAgent(req, raw);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: 401 });
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
  }
  const parsed = payloadSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid payload", issues: parsed.error.issues.slice(0, 10) }, { status: 400 });
  }
  try {
    const result = await ingest(parsed.data, auth.uid);
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    console.error("[netwatch] ingest failed:", e);
    return NextResponse.json({ error: "ingest failed" }, { status: 500 });
  }
}
