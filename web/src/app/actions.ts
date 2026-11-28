"use server";

import { revalidatePath } from "next/cache";
import { eq, inArray, sql } from "drizzle-orm";
import { AuthError } from "next-auth";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { signIn, signOut } from "@/auth";
import { getDb, schema } from "@/lib/db";
import { requireAdmin, requireUser } from "@/lib/session";

export type ActionState = { error?: string; ok?: string; email?: string } | undefined;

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
  // New self-service accounts are viewers (read-only). An admin can promote them in Settings.
  const count = await db.select({ n: sql<number>`count(*)::int` }).from(schema.users);
  const role = (count[0]?.n ?? 0) === 0 ? "admin" : (process.env.SIGNUP_ROLE === "admin" ? "admin" : "viewer");
  await db.insert(schema.users).values({ name, email, role, passwordHash: await bcrypt.hash(password, 10) });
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
async function queue(type: string, target: string | null, params: Record<string, unknown> | null, by: string) {
  const db = await getDb();
  const [row] = await db.insert(schema.actions).values({ type, target, params, createdBy: by }).returning();
  return row;
}

const ipRe = /^(\d{1,3}\.){3}\d{1,3}$/;
const hostRe = /^[a-zA-Z0-9.-]{1,253}$/;

// ---------------------------------------------------------------- devices
export async function setTrusted(deviceId: number, trusted: boolean) {
  await requireAdmin();
  const db = await getDb();
  await db.update(schema.devices).set({ trusted }).where(eq(schema.devices.id, deviceId));
  revalidatePath("/", "layout");
}

export async function trustAllOnline() {
  await requireAdmin();
  const db = await getDb();
  await db.update(schema.devices).set({ trusted: true }).where(eq(schema.devices.status, "up"));
  revalidatePath("/", "layout");
}

export async function updateDevice(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const id = Number(form.get("id"));
  const name = String(form.get("name") ?? "").trim().slice(0, 64) || null;
  const tags =
    String(form.get("tags") ?? "")
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 8)
      .join(",") || null;
  const db = await getDb();
  await db.update(schema.devices).set({ name, tags }).where(eq(schema.devices.id, id));
  revalidatePath("/", "layout");
  return { ok: "Saved" };
}

export async function deleteDevice(deviceId: number) {
  await requireAdmin();
  const db = await getDb();
  await db.delete(schema.devices).where(eq(schema.devices.id, deviceId));
  revalidatePath("/", "layout");
}

// ---------------------------------------------------------------- defence
export async function blockIp(ip: string, mac?: string | null) {
  const user = await requireAdmin();
  if (!ipRe.test(ip)) throw new Error("Invalid IP address");
  const db = await getDb();
  const [gw] = await db.select({ ip: schema.devices.ip }).from(schema.devices).where(eq(schema.devices.isGateway, true));
  if (gw?.ip === ip) throw new Error("That is your router. Blocking it would cut off the agent.");
  await queue("block", ip, mac ? { mac } : null, user.email ?? "admin");
  revalidatePath("/", "layout");
}

export async function unblockIp(ip: string) {
  const user = await requireAdmin();
  if (!ipRe.test(ip)) throw new Error("Invalid IP address");
  await queue("unblock", ip, null, user.email ?? "admin");
  revalidatePath("/", "layout");
}

export async function blockFromForm(_: ActionState, form: FormData): Promise<ActionState> {
  const ip = String(form.get("ip") ?? "").trim();
  if (!ipRe.test(ip)) return { error: "Enter a valid IPv4 address." };
  try {
    await blockIp(ip);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not queue the block." };
  }
  return { ok: `Block queued for ${ip}` };
}

export async function setArpProtection(enable: boolean, gatewayIp: string) {
  const user = await requireAdmin();
  if (!ipRe.test(gatewayIp)) throw new Error("Invalid gateway IP");
  await queue(enable ? "arp_protect" : "arp_unprotect", gatewayIp, null, user.email ?? "admin");
  revalidatePath("/", "layout");
}

export async function cancelAction(id: number) {
  await requireAdmin();
  const db = await getDb();
  await db.update(schema.actions).set({ status: "cancelled" }).where(eq(schema.actions.id, id));
  revalidatePath("/", "layout");
}

// ---------------------------------------------------------------- alerts
export async function setAlertStatus(ids: number[], status: "open" | "acknowledged" | "resolved") {
  await requireAdmin();
  if (!ids.length) return;
  const db = await getDb();
  await db.update(schema.alerts).set({ status }).where(inArray(schema.alerts.id, ids));
  revalidatePath("/", "layout");
}

export async function blockAlertSource(alertId: number) {
  await requireAdmin();
  const db = await getDb();
  const [a] = await db.select().from(schema.alerts).where(eq(schema.alerts.id, alertId));
  if (!a?.srcIp) throw new Error("This alert has no source IP to block");
  await blockIp(a.srcIp, a.srcMac);
  await db.update(schema.alerts).set({ status: "acknowledged" }).where(eq(schema.alerts.id, alertId));
  revalidatePath("/", "layout");
}

// ---------------------------------------------------------------- tools
const toolSchema = z.object({
  type: z.enum(["traceroute", "dns", "speedtest", "scan", "ping"]),
  target: z.string().trim().max(253).optional(),
});

export async function runTool(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireAdmin();
  const parsed = toolSchema.safeParse({ type: form.get("type"), target: form.get("target") || undefined });
  if (!parsed.success) return { error: "Invalid request" };
  const { type, target } = parsed.data;
  if (type !== "speedtest" && (!target || !hostRe.test(target))) return { error: "Enter a valid host name or IP address." };
  if (type === "scan" && !ipRe.test(target!)) return { error: "Port scans need an IPv4 address." };
  const params: Record<string, unknown> = {};
  if (type === "dns") params.record = String(form.get("record") ?? "A");
  await queue(type, target ?? null, params, user.email ?? "admin");
  revalidatePath("/", "layout");
  return { ok: "Queued — the agent will run it on its next check-in." };
}

export async function scanDevice(ip: string) {
  const user = await requireAdmin();
  if (!ipRe.test(ip)) throw new Error("Invalid IP");
  await queue("scan", ip, null, user.email ?? "admin");
  revalidatePath("/", "layout");
}

// ---------------------------------------------------------------- users
const newUser = z.object({
  name: z.string().trim().min(1).max(64),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8, "Password must be at least 8 characters"),
  role: z.enum(["admin", "viewer"]),
});

export async function createUser(_: ActionState, form: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = newUser.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const db = await getDb();
  const [exists] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, parsed.data.email));
  if (exists) return { error: "A user with that email already exists." };
  await db.insert(schema.users).values({
    name: parsed.data.name,
    email: parsed.data.email,
    role: parsed.data.role,
    passwordHash: await bcrypt.hash(parsed.data.password, 10),
  });
  revalidatePath("/settings");
  return { ok: `Added ${parsed.data.email}` };
}

export async function setUserRole(id: number, role: "admin" | "viewer") {
  const me = await requireAdmin();
  if (role !== "admin" && role !== "viewer") throw new Error("Invalid role");
  const db = await getDb();
  if (role === "viewer") {
    // never leave the system without an administrator
    const admins = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.role, "admin"));
    if (admins.length <= 1 && admins[0]?.id === id) throw new Error("There must be at least one administrator.");
    if (String(id) === me.id && admins.length <= 1) throw new Error("You are the only administrator.");
  }
  await db.update(schema.users).set({ role }).where(eq(schema.users.id, id));
  revalidatePath("/dashboard/settings");
}

export async function deleteUser(id: number) {
  const me = await requireAdmin();
  if (String(id) === me.id) throw new Error("You cannot delete your own account");
  const db = await getDb();
  await db.delete(schema.users).where(eq(schema.users.id, id));
  revalidatePath("/settings");
}

export async function changePassword(_: ActionState, form: FormData): Promise<ActionState> {
  const me = await requireUser();
  const current = String(form.get("current") ?? "");
  const next = String(form.get("next") ?? "");
  if (next.length < 8) return { error: "New password must be at least 8 characters." };
  const db = await getDb();
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, Number(me.id)));
  if (!u || !(await bcrypt.compare(current, u.passwordHash))) return { error: "Current password is wrong." };
  await db.update(schema.users).set({ passwordHash: await bcrypt.hash(next, 10) }).where(eq(schema.users.id, u.id));
  return { ok: "Password changed." };
}
