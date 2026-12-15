"use server";

import { isIP, isIPv4 } from "node:net";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray } from "drizzle-orm";
import { AuthError } from "next-auth";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { signIn, signOut } from "@/auth";
import { getDb, schema } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { getSetting, setSetting, type AgentInfo } from "@/lib/settings";
import { rotateAgentKey } from "@/lib/tenant";
import { BLOCK_DURATIONS, type SecurityBaseline } from "@/lib/defence-policy";
import { clearTimedBlock, hasActiveCommand, normalizePolicy, setTimedBlock } from "@/lib/defence-engine";
import { deviceLabel } from "@/lib/net";

/*
 * Every account is its own workspace with full control over it: its own agent,
 * devices, alerts and defence. Each action below only touches rows owned by the
 * signed-in account, so nobody can see or block anything on someone else's network.
 */

export type ActionState = { error?: string; ok?: string; email?: string } | undefined;

async function me() {
  const user = await requireUser();
  return { uid: Number(user.id), email: user.email ?? "you" };
}

// ---------------------------------------------------------------- auth
export async function loginAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await signIn("credentials", {
      email: String(form.get("email") ?? ""),
      password: String(form.get("password") ?? ""),
      redirectTo: "/dashboard",
    });
  } catch (e) {
    if (e instanceof AuthError) return { error: "Wrong email or password.", email: String(form.get("email") ?? "") };
    throw e;
  }
}

const signup = z.object({
  name: z.string().trim().min(1, "Enter your name").max(64),
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

export async function signupAction(_: ActionState, form: FormData): Promise<ActionState> {
  if (process.env.ALLOW_SIGNUP === "false") return { error: "Sign-up is disabled on this server." };
  const parsed = signup.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input", email: String(form.get("email") ?? "") };
  const { name, email, password } = parsed.data;
  const db = await getDb();
  const [exists] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email));
  if (exists) return { error: "An account with that email already exists. Try signing in.", email };
  // Every account owns a private workspace with full access to it.
  await db.insert(schema.users).values({ name, email, role: "admin", passwordHash: await bcrypt.hash(password, 10) });
  try {
    await signIn("credentials", { email, password, redirectTo: "/dashboard" });
  } catch (e) {
    if (e instanceof AuthError) return { error: "Account created — please sign in." };
    throw e;
  }
}

export async function logoutAction() {
  await signOut({ redirectTo: "/login" });
}

// ---------------------------------------------------------------- helpers
async function queue(uid: number, type: string, target: string | null, params: Record<string, unknown> | null, by: string) {
  const db = await getDb();
  const [row] = await db.insert(schema.actions).values({ userId: uid, type, target, params, createdBy: by }).returning();
  return row;
}

const MAX_PG_INT = 2_147_483_647;
const isValidId = (id: number) => Number.isInteger(id) && id > 0 && id <= MAX_PG_INT;
const isValidIpv4 = (ip: string) => isIPv4(ip);
const macRe = /^([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}$/;
const normalizeMac = (mac?: string | null) => {
  const m = mac?.trim();
  return m && macRe.test(m) ? m.toLowerCase().replace(/-/g, ":") : null;
};
const isReservedOrLoopback = (ip: string) => {
  if (!isIPv4(ip)) return true;
  const first = Number(ip.split(".")[0]);
  return first === 0 || first === 127 || first >= 224 || ip === "255.255.255.255";
};
const hostLabelRe = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*\.?$/;
const isValidHostOrIp = (target: string) =>
  target.length <= 253 && (isIP(target) !== 0 || hostLabelRe.test(target));
const done = () => revalidatePath("/", "layout");

// ---------------------------------------------------------------- devices
export async function setTrusted(deviceId: number, trusted: boolean) {
  if (!isValidId(deviceId)) throw new Error("Invalid device");
  const { uid } = await me();
  const db = await getDb();
  await db.update(schema.devices).set({ trusted }).where(and(eq(schema.devices.id, deviceId), eq(schema.devices.userId, uid)));
  done();
}

export async function trustAllOnline() {
  const { uid } = await me();
  const db = await getDb();
  await db.update(schema.devices).set({ trusted: true }).where(and(eq(schema.devices.userId, uid), eq(schema.devices.status, "up")));
  done();
}

export async function updateDevice(_: ActionState, form: FormData): Promise<ActionState> {
  const { uid } = await me();
  const id = Number(form.get("id"));
  if (!isValidId(id)) return { error: "Invalid device" };
  const name = String(form.get("name") ?? "").trim().slice(0, 64) || null;
  const tags =
    [
      ...new Set(
        String(form.get("tags") ?? "")
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    ]
      .slice(0, 8)
      .join(",") || null;
  const db = await getDb();
  const [updated] = await db
    .update(schema.devices)
    .set({ name, tags })
    .where(and(eq(schema.devices.id, id), eq(schema.devices.userId, uid)))
    .returning({ id: schema.devices.id });
  if (!updated) return { error: "Device not found" };
  done();
  return { ok: "Saved" };
}

export async function deleteDevice(deviceId: number) {
  if (!isValidId(deviceId)) throw new Error("Invalid device");
  const { uid } = await me();
  const db = await getDb();
  await db.delete(schema.devices).where(and(eq(schema.devices.id, deviceId), eq(schema.devices.userId, uid)));
  done();
  redirect("/dashboard/devices");
}

// ---------------------------------------------------------------- defence
/** Never block the router or the agent's own machine: it would cut the agent off. */
async function assertBlockable(uid: number, ip: string) {
  if (!isValidIpv4(ip)) throw new Error("Invalid IP address");
  if (isReservedOrLoopback(ip)) throw new Error("Cannot block loopback, multicast, or unspecified addresses.");
  const db = await getDb();
  const [gw] = await db
    .select({ ip: schema.devices.ip })
    .from(schema.devices)
    .where(and(eq(schema.devices.userId, uid), eq(schema.devices.isGateway, true)));
  const agent = await getSetting<AgentInfo>("agent", uid);
  if (ip === gw?.ip || ip === agent?.gateway_ip) throw new Error("That is your router. Blocking it would cut off the agent.");
  if (agent?.ip && ip === agent.ip) throw new Error("That is the machine the agent runs on.");
}

const ALLOWED_DURATIONS = new Set<number>(BLOCK_DURATIONS.map((d) => d.minutes));

export async function blockIp(ip: string, mac?: string | null, durationMinutes = 0) {
  const { uid, email } = await me();
  await assertBlockable(uid, ip);
  let cleanMac = normalizeMac(mac);
  const db = await getDb();
  if (!cleanMac) {
    const [known] = await db
      .select({ mac: schema.devices.mac })
      .from(schema.devices)
      .where(and(eq(schema.devices.userId, uid), eq(schema.devices.ip, ip)))
      .limit(1);
    cleanMac = normalizeMac(known?.mac);
  }
  const dur = ALLOWED_DURATIONS.has(durationMinutes) ? durationMinutes : 0;
  await setTimedBlock(uid, ip, cleanMac, dur);
  if (!(await hasActiveCommand(uid, ["block"], ip))) {
    await queue(uid, "block", ip, { ...(cleanMac ? { mac: cleanMac } : {}), ...(dur > 0 ? { durationMinutes: dur } : {}) }, email);
  }
  done();
}

export async function unblockIp(ip: string, mac?: string | null) {
  const { uid, email } = await me();
  if (!isValidIpv4(ip)) throw new Error("Invalid IP address");
  const cleanMac = normalizeMac(mac);
  await clearTimedBlock(uid, ip);
  if (!(await hasActiveCommand(uid, ["unblock"], ip))) {
    await queue(uid, "unblock", ip, cleanMac ? { mac: cleanMac } : null, email);
  }
  done();
}

export async function blockFromForm(_: ActionState, form: FormData): Promise<ActionState> {
  const ip = String(form.get("ip") ?? "").trim();
  if (!isValidIpv4(ip)) return { error: "Enter a valid IPv4 address." };
  const dur = Number(form.get("duration") ?? 0);
  try {
    await blockIp(ip, null, Number.isFinite(dur) ? dur : 0);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not queue the block." };
  }
  const label = dur > 0 ? ` (${dur >= 60 ? `${dur / 60}h` : `${dur}m`})` : "";
  return { ok: `Block queued for ${ip}${label}` };
}

export async function setArpProtection(enable: boolean, gatewayIp: string) {
  const { uid, email } = await me();
  if (!isValidIpv4(gatewayIp)) throw new Error("Invalid gateway IP");
  const cmdType = enable ? "arp_protect" : "arp_unprotect";
  if (!(await hasActiveCommand(uid, [cmdType], gatewayIp))) {
    await queue(uid, cmdType, gatewayIp, null, email);
  }
  done();
}

export async function updateAutoDefenceAction(_: ActionState, form: FormData): Promise<ActionState> {
  const { uid } = await me();
  const enabled = form.get("enabled") === "on";
  const durationMinutes = Number(form.get("durationMinutes") ?? 15);
  const types = form.getAll("types").map((v) => String(v));
  const policy = normalizePolicy({
    enabled,
    durationMinutes: ALLOWED_DURATIONS.has(durationMinutes) && durationMinutes > 0 ? durationMinutes : 15,
    types: types as never,
  });
  await setSetting("auto_defence", policy, uid);
  done();
  return { ok: policy.enabled ? "Auto-quarantine playbook enabled." : "Auto-quarantine playbook paused." };
}

export async function captureSecurityBaseline() {
  const { uid } = await me();
  const db = await getDb();
  const [devices, ports] = await Promise.all([
    db.select().from(schema.devices).where(eq(schema.devices.userId, uid)),
    db
      .select({ deviceId: schema.portScans.deviceId, port: schema.portScans.port })
      .from(schema.portScans)
      .innerJoin(schema.devices, eq(schema.devices.id, schema.portScans.deviceId))
      .where(eq(schema.devices.userId, uid)),
  ]);
  const portsByDev = new Map<number, number[]>();
  for (const p of ports) {
    const arr = portsByDev.get(p.deviceId) ?? [];
    arr.push(p.port);
    portsByDev.set(p.deviceId, arr);
  }
  const map: SecurityBaseline["devices"] = {};
  for (const d of devices) {
    map[d.mac] = {
      ip: d.ip,
      name: deviceLabel(d),
      ports: (portsByDev.get(d.id) ?? []).sort((a, b) => a - b),
    };
  }
  await setSetting("security_baseline", { capturedAt: new Date().toISOString(), devices: map } satisfies SecurityBaseline, uid);
  done();
}

export async function clearSecurityBaseline() {
  const { uid } = await me();
  const db = await getDb();
  await db
    .delete(schema.settings)
    .where(and(eq(schema.settings.userId, uid), eq(schema.settings.key, "security_baseline")));
  done();
}

export async function cancelAction(id: number) {
  if (!isValidId(id)) throw new Error("Invalid action");
  const { uid } = await me();
  const db = await getDb();
  await db
    .update(schema.actions)
    .set({ status: "cancelled" })
    .where(and(eq(schema.actions.id, id), eq(schema.actions.userId, uid), inArray(schema.actions.status, ["pending", "running"])));
  done();
}

// ---------------------------------------------------------------- alerts
export async function setAlertStatus(ids: number[], status: "open" | "acknowledged" | "resolved") {
  const { uid } = await me();
  const cleanIds = ids.filter(isValidId);
  if (!cleanIds.length) return;
  if (!["open", "acknowledged", "resolved"].includes(status)) throw new Error("Invalid status");
  const db = await getDb();
  await db.update(schema.alerts).set({ status }).where(and(eq(schema.alerts.userId, uid), inArray(schema.alerts.id, cleanIds)));
  done();
}

export async function blockAlertSource(alertId: number) {
  if (!isValidId(alertId)) throw new Error("Invalid alert");
  const { uid } = await me();
  const db = await getDb();
  const [a] = await db.select().from(schema.alerts).where(and(eq(schema.alerts.id, alertId), eq(schema.alerts.userId, uid)));
  if (!a?.srcIp) throw new Error("This alert has no source IP to block");
  await blockIp(a.srcIp, a.srcMac);
  await db.update(schema.alerts).set({ status: "acknowledged" }).where(and(eq(schema.alerts.id, alertId), eq(schema.alerts.userId, uid)));
  done();
}

// ---------------------------------------------------------------- tools
const DNS_RECORDS = new Set(["A", "AAAA", "MX", "NS", "TXT", "CNAME", "PTR", "SOA"]);
const toolSchema = z.object({
  type: z.enum(["traceroute", "dns", "speedtest", "scan", "ping"]),
  target: z.string().trim().max(253).optional(),
});

export async function runTool(_: ActionState, form: FormData): Promise<ActionState> {
  const { uid, email } = await me();
  const parsed = toolSchema.safeParse({ type: form.get("type"), target: form.get("target") || undefined });
  if (!parsed.success) return { error: "Invalid request" };
  const { type, target } = parsed.data;
  if (type !== "speedtest" && (!target || !isValidHostOrIp(target))) return { error: "Enter a valid host name or IP address." };
  if (type === "scan" && !isValidIpv4(target!)) return { error: "Port scans need a valid IPv4 address." };
  const params: Record<string, unknown> = {};
  if (type === "dns") {
    const rec = String(form.get("record") ?? "A").toUpperCase();
    if (!DNS_RECORDS.has(rec)) return { error: "Unsupported DNS record type." };
    params.record = rec;
  }
  await queue(uid, type, target ?? null, params, email);
  done();
  return { ok: "Queued — the agent will run it on its next check-in." };
}

export async function scanDevice(ip: string) {
  const { uid, email } = await me();
  if (!isValidIpv4(ip)) throw new Error("Invalid IP");
  await queue(uid, "scan", ip, null, email);
  done();
}

// ---------------------------------------------------------------- account
export async function newAgentKey() {
  const { uid } = await me();
  await rotateAgentKey(uid);
  revalidatePath("/dashboard", "layout");
}

export async function changePassword(_: ActionState, form: FormData): Promise<ActionState> {
  const { uid } = await me();
  const current = String(form.get("current") ?? "");
  const next = String(form.get("next") ?? "");
  if (next.length < 8) return { error: "New password must be at least 8 characters." };
  const db = await getDb();
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, uid));
  if (!u || !(await bcrypt.compare(current, u.passwordHash))) return { error: "Current password is wrong." };
  await db.update(schema.users).set({ passwordHash: await bcrypt.hash(next, 10) }).where(eq(schema.users.id, u.id));
  return { ok: "Password changed." };
}
