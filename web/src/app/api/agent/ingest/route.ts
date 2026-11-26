import { NextResponse } from "next/server";
import { verifyAgent } from "@/lib/agent-auth";
import { ingest, payloadSchema } from "@/lib/ingest";

/** Agent uploads a batch of results (devices, latency, ports, bandwidth, alerts). */
export async function POST(req: Request) {
  const raw = await req.text();
  const err = verifyAgent(req, raw);
  if (err) return NextResponse.json({ error: err }, { status: 401 });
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
  const result = await ingest(parsed.data);
  return NextResponse.json({ ok: true, ...result });
}
