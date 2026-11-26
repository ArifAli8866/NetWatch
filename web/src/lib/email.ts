import "server-only";
import nodemailer from "nodemailer";
import type { Alert } from "./db/schema";
import { ALERT_LABELS } from "./net";

export function emailConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.ALERT_EMAIL_TO);
}

export async function sendAlertEmail(alert: Alert) {
  if (!emailConfigured()) return false;
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: Number(process.env.SMTP_PORT ?? 587) === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  const label = ALERT_LABELS[alert.type] ?? alert.type;
  await transport.sendMail({
    from: process.env.SMTP_FROM ?? process.env.SMTP_USER ?? "netwatch@localhost",
    to: process.env.ALERT_EMAIL_TO,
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
