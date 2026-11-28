import "server-only";
import nodemailer from "nodemailer";
import type { Alert } from "./db/schema";
import { eq } from "drizzle-orm";
import { ALERT_LABELS } from "./net";
import { getDb, schema } from "./db";

export function emailConfigured() {
  return Boolean(process.env.SMTP_HOST);
}

/** Emails a high/critical alert to the owner of the workspace it belongs to. */
export async function sendAlertEmail(alert: Alert, uid: number) {
  if (!emailConfigured()) return false;
  const db = await getDb();
  const [owner] = await db.select({ email: schema.users.email }).from(schema.users).where(eq(schema.users.id, uid));
  if (!owner?.email || owner.email.endsWith(".local")) return false;
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: Number(process.env.SMTP_PORT ?? 587) === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  const label = ALERT_LABELS[alert.type] ?? alert.type;
  await transport.sendMail({
    from: process.env.SMTP_FROM ?? process.env.SMTP_USER ?? "netwatch@localhost",
    to: owner.email,
    subject: `[NetWatch] ${alert.severity.toUpperCase()}: ${label}`,
    text: [
      `${label} detected at ${alert.ts.toISOString()}`,
      "",
      alert.message,
      "",
      `Attacker IP:  ${alert.srcIp ?? "-"}`,
      `Attacker MAC: ${alert.srcMac ?? "-"}`,
      `Target:       ${alert.target ?? "-"}`,
      `Severity:     ${alert.severity}`,
      "",
      "Open the NetWatch dashboard to block the attacker.",
    ].join("\n"),
  });
  return true;
}
