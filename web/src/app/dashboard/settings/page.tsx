import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowUpRight, Mail, Palette, ShieldCheck, UserRound, Users, Wifi } from "lucide-react";
import { PageHeader, Tag } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { ThemeToggle } from "@/components/theme-toggle";
import { getAgentStatus, getUsers } from "@/lib/queries";
import { requireUser } from "@/lib/session";
import { emailConfigured } from "@/lib/email";
import { timeAgo } from "@/lib/net";
import { deleteUser, setUserRole } from "@/app/actions";
import { NewUserForm, PasswordForm } from "./forms";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser();
  const admin = user.role === "admin";
  const [{ agent, online }, users] = await Promise.all([getAgentStatus(), admin ? getUsers() : []]);

  return (
    <>
      <PageHeader title="Settings" description="Appearance, your account, the agent and who can sign in." />

      <div className="mx-auto max-w-3xl space-y-6">
        <Group icon={Palette} tint="#bf5af2" title="Appearance" desc="Choose how NetWatch looks on this device.">
          <Row label="Theme" hint="System follows your device setting.">
            <div className="w-64">
              <ThemeToggle />
            </div>
          </Row>
        </Group>

        <Group icon={UserRound} tint="#0a84ff" title="Account" desc="The account you are signed in with.">
          <Row label="Name">
            <span className="text-[14px]">{user.name}</span>
          </Row>
          <Row label="Email">
            <span className="text-[14px] text-muted">{user.email}</span>
          </Row>
          <Row label="Role" hint={admin ? "Full access to every feature." : "Read-only. Ask an administrator for full access."}>
            <Tag tone={admin ? "accent" : "neutral"}>{admin ? "Administrator" : "Viewer"}</Tag>
          </Row>
          <div className="px-5 py-4">
            <div className="mb-3 text-[14px] font-medium">Change password</div>
            <div className="max-w-sm">
              <PasswordForm />
            </div>
          </div>
        </Group>

        <Group icon={Wifi} tint="#30d158" title="Network agent" desc="The small program that scans your network.">
          <Row label="Status">
            <Tag tone={online ? "ok" : "neutral"}>{online ? "Online" : "Offline"}</Tag>
          </Row>
          {agent ? (
            <>
              <Row label="Host"><span className="mono">{agent.hostname ?? "—"}</span></Row>
              <Row label="Network"><span className="mono">{agent.subnet ?? "—"}</span></Row>
              <Row label="Mode"><span className="mono">{agent.mode ?? "—"}</span></Row>
              <Row label="Last check-in"><span className="text-[14px] text-muted">{timeAgo(agent.lastSeen)}</span></Row>
            </>
          ) : null}
          <div className="px-5 py-4">
            <Link href="/dashboard/setup" className="btn btn-primary">
              {online ? "Add another machine" : "Connect an agent"} <ArrowUpRight className="size-3.5" />
            </Link>
          </div>
        </Group>

        <Group icon={Mail} tint="#ff9f0a" title="Email alerts" desc="Get an email for every high or critical alert.">
          <Row label="Status">
            <Tag tone={emailConfigured() ? "ok" : "neutral"}>{emailConfigured() ? "On" : "Not configured"}</Tag>
          </Row>
          <div className="px-5 py-4 text-[13px] text-muted">
            {emailConfigured() ? (
              <>Sending to <span className="font-medium text-fg">{process.env.ALERT_EMAIL_TO}</span>.</>
            ) : (
              <>
                Set <span className="mono">SMTP_HOST</span>, <span className="mono">SMTP_USER</span>,{" "}
                <span className="mono">SMTP_PASS</span> and <span className="mono">ALERT_EMAIL_TO</span> in the server
                environment to turn this on.
              </>
            )}
          </div>
        </Group>

        {admin ? (
          <Group icon={Users} tint="#5e5ce6" title="Users" desc="Who can sign in, and what they can do.">
            <ul className="divide-y divide-line">
              {users.map((u) => {
                const isMe = String(u.id) === user.id;
                return (
                  <li key={u.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#5ac8fa] to-[#0a84ff] text-[13px] font-semibold text-white">
                      {(u.name || u.email).slice(0, 1).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] font-medium">
                        {u.name} {isMe ? <span className="text-xs font-normal text-subtle">(you)</span> : null}
                      </div>
                      <div className="truncate text-[12.5px] text-muted">{u.email}</div>
                    </div>
                    <Tag tone={u.role === "admin" ? "accent" : "neutral"}>{u.role === "admin" ? "Admin" : "Viewer"}</Tag>
                    {!isMe ? (
                      <div className="flex gap-1">
                        <ActionButton
                          className="btn py-1 text-xs"
                          action={setUserRole.bind(null, u.id, u.role === "admin" ? "viewer" : "admin")}
                        >
                          {u.role === "admin" ? "Make viewer" : (
                            <>
                              <ShieldCheck className="size-3.5" /> Make admin
                            </>
                          )}
                        </ActionButton>
                        <ActionButton
                          className="btn btn-ghost py-1 text-xs text-bad"
                          action={deleteUser.bind(null, u.id)}
                          confirm={`Remove ${u.email}?`}
                        >
                          Remove
                        </ActionButton>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            <div className="border-t border-line px-5 py-4">
              <div className="mb-3 text-[14px] font-medium">Add a user</div>
              <div className="max-w-sm">
                <NewUserForm />
              </div>
            </div>
          </Group>
        ) : null}
      </div>
    </>
  );
}

/** An inset, grouped list section like iOS/macOS Settings. */
function Group({
  icon: Icon,
  tint,
  title,
  desc,
  children,
}: {
  icon: typeof Palette;
  tint: string;
  title: string;
  desc: string;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="mb-2.5 flex items-center gap-2.5 px-1">
        <span className="flex size-7 items-center justify-center rounded-[9px] text-white" style={{ background: tint }}>
          <Icon className="size-4" strokeWidth={2} />
        </span>
        <div>
          <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
          <p className="text-xs text-muted">{desc}</p>
        </div>
      </div>
      <div className="card divide-y divide-line overflow-hidden">{children}</div>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
      <div>
        <div className="text-[14px]">{label}</div>
        {hint ? <div className="text-xs text-subtle">{hint}</div> : null}
      </div>
      <div className="flex items-center">{children}</div>
    </div>
  );
}
