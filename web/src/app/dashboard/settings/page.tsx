import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowUpRight, Mail, Palette, UserRound, Wifi } from "lucide-react";
import { PageHeader, Tag } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { ThemeToggle } from "@/components/theme-toggle";
import { getAgentStatus } from "@/lib/queries";
import { getAgentKey } from "@/lib/tenant";
import { requireUser } from "@/lib/session";
import { emailConfigured } from "@/lib/email";
import { timeAgo } from "@/lib/net";
import { newAgentKey } from "@/app/actions";
import { SecretField } from "@/components/agent-setup";
import { PasswordForm } from "./forms";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser();
  const [{ agent, online }, key] = await Promise.all([getAgentStatus(), getAgentKey(Number(user.id))]);

  return (
    <>
      <PageHeader title="Settings" description="Appearance, your account and your network agent." />

      <div className="grid w-full items-start gap-4 xl:grid-cols-2">
        <div className="space-y-4">
          <Group icon={UserRound} tint="#0a84ff" title="Account" desc="The account you are signed in with.">
            <Row label="Name">
              <span className="text-[14px]">{user.name}</span>
            </Row>
            <Row label="Email">
              <span className="text-[14px] break-all text-muted">{user.email}</span>
            </Row>
            <Row label="Access" hint="Your workspace is private. Only you can see and control your network.">
              <Tag tone="accent">Owner · full access</Tag>
            </Row>
            <div className="px-4 py-4 sm:px-5">
              <div className="mb-3 text-[14px] font-medium">Change password</div>
              <div className="w-full max-w-sm">
                <PasswordForm />
              </div>
            </div>
          </Group>

          <Group icon={Palette} tint="#bf5af2" title="Appearance" desc="Choose how NetWatch looks on this device.">
            <Row label="Theme" hint="System follows your device setting.">
              <div className="w-full sm:w-64">
                <ThemeToggle />
              </div>
            </Row>
          </Group>
        </div>

        <div className="space-y-4">
          <Group icon={Wifi} tint="#30d158" title="Network agent" desc="The small program that scans your network.">
            <Row label="Status">
              <Tag tone={online ? "ok" : "neutral"}>{online ? "Online" : "Offline"}</Tag>
            </Row>
            {agent ? (
              <>
                <Row label="Host"><span className="mono break-all">{agent.hostname ?? "—"}</span></Row>
                <Row label="Network"><span className="mono">{agent.subnet ?? "—"}</span></Row>
                <Row label="Mode"><span className="mono">{agent.mode ?? "—"}</span></Row>
                <Row label="Last check-in"><span className="text-[14px] text-muted">{timeAgo(agent.lastSeen)}</span></Row>
              </>
            ) : null}
            <div className="px-4 py-4 sm:px-5">
              <div className="mb-1 text-[14px]">Agent key</div>
              <div className="mb-3 text-xs text-subtle">
                Your personal key. Agents using it report to your workspace only. Make a new one if it leaks; agents
                using the old key stop until you reinstall them with the new command.
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="w-full min-w-0 sm:w-auto sm:flex-1">
                  <SecretField value={key} />
                </div>
                <ActionButton className="btn" action={newAgentKey} confirm="Make a new agent key? Running agents will need the new command.">
                  New key
                </ActionButton>
              </div>
            </div>
            <div className="px-4 py-4 sm:px-5">
              <Link href="/dashboard/setup" className="btn btn-primary">
                {online ? "Add another machine" : "Connect an agent"} <ArrowUpRight className="size-3.5" />
              </Link>
            </div>
          </Group>

          <Group icon={Mail} tint="#ff9f0a" title="Email alerts" desc="Get an email for every high or critical alert.">
            <Row label="Status">
              <Tag tone={emailConfigured() ? "ok" : "neutral"}>{emailConfigured() ? "On" : "Not configured"}</Tag>
            </Row>
            <div className="px-4 py-4 text-[13px] text-muted sm:px-5">
              {emailConfigured() ? (
                <>Alerts are sent to <span className="font-medium text-fg break-all">{user.email}</span>.</>
              ) : (
                <>
                  Email delivery is not set up on this server. Self-hosting? Set <span className="mono">SMTP_HOST</span>,{" "}
                  <span className="mono">SMTP_USER</span> and <span className="mono">SMTP_PASS</span> to turn it on.
                </>
              )}
            </div>
          </Group>
        </div>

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
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
      <div className="min-w-0">
        <div className="text-[14px]">{label}</div>
        {hint ? <div className="text-xs text-subtle">{hint}</div> : null}
      </div>
      <div className="flex max-w-full items-center">{children}</div>
    </div>
  );
}
