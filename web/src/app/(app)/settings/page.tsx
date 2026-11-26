import { headers } from "next/headers";
import { PageHeader, Tag } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { getAgentStatus, getUsers } from "@/lib/queries";
import { requireUser } from "@/lib/session";
import { emailConfigured } from "@/lib/email";
import { timeAgo } from "@/lib/net";
import { deleteUser } from "@/app/actions";
import { NewUserForm, PasswordForm, SecretField } from "./forms";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser();
  const admin = user.role === "admin";
  const [{ agent, online }, users, h] = await Promise.all([getAgentStatus(), admin ? getUsers() : [], headers()]);
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;

  return (
    <>
      <PageHeader title="Settings" description="Agent connection, alerts and user accounts" />

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card p-5">
          <div className="flex items-center justify-between">
            <h2 className="card-title">Network agent</h2>
            <Tag tone={online ? "ok" : "bad"}>{online ? "Online" : "Offline"}</Tag>
          </div>
          <dl className="mt-4 space-y-2 text-[13px]">
            {[
              ["Host", agent?.hostname],
              ["Interface", agent?.iface],
              ["Subnet", agent?.subnet],
              ["Gateway", agent?.gateway_ip],
              ["Mode", agent?.mode],
              ["Version", agent?.version],
              ["Last check-in", agent ? timeAgo(agent.lastSeen) : undefined],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4">
                <dt className="text-muted">{k}</dt>
                <dd className="mono truncate">{v ?? "—"}</dd>
              </div>
            ))}
          </dl>
          {admin ? (
            <div className="mt-5 space-y-3 border-t border-line pt-4">
              <div>
                <div className="label">Server URL</div>
                <div className="mono rounded-lg bg-panel-2 px-3 py-2">{origin}</div>
              </div>
              <div>
                <div className="label">Agent API key</div>
                {process.env.AGENT_API_KEY ? (
                  <SecretField value={process.env.AGENT_API_KEY} />
                ) : (
                  <p className="text-xs text-bad">AGENT_API_KEY is not set on the server.</p>
                )}
              </div>
              <div>
                <div className="label">Start the agent on a Linux machine in the LAN</div>
                <pre className="overflow-x-auto rounded-lg bg-panel-2 p-3 font-mono text-xs leading-relaxed">
{`cd agent
sudo NETWATCH_SERVER=${origin} \\
     NETWATCH_API_KEY=<key> \\
     python3 netwatch_agent.py`}
                </pre>
              </div>
            </div>
          ) : null}
        </section>

        <section className="card p-5">
          <h2 className="card-title">Email alerts</h2>
          <div className="mt-3 flex items-center gap-2">
            <span className={`size-2 rounded-full ${emailConfigured() ? "bg-ok" : "bg-subtle"}`} />
            <span className="text-[13px]">
              {emailConfigured() ? `Sending high and critical alerts to ${process.env.ALERT_EMAIL_TO}` : "Not configured"}
            </span>
          </div>
          <p className="mt-2 text-xs text-muted">
            Set <span className="mono">SMTP_HOST</span>, <span className="mono">SMTP_PORT</span>, <span className="mono">SMTP_USER</span>,{" "}
            <span className="mono">SMTP_PASS</span> and <span className="mono">ALERT_EMAIL_TO</span> in the environment to email every high or critical alert.
          </p>
          {admin ? (
            <div className="mt-6 border-t border-line pt-4">
              <h2 className="card-title mb-3">Change your password</h2>
              <PasswordForm />
            </div>
          ) : null}
        </section>
      </div>

      {admin ? (
        <section className="card mt-4 overflow-hidden">
          <div className="card-head"><h2 className="card-title">Users</h2></div>
          <div className="grid gap-6 px-5 pb-5 lg:grid-cols-3">
            <div className="overflow-x-auto lg:col-span-2">
              <table className="table">
                <thead><tr><th>Name</th><th>Email</th><th>Role</th><th /></tr></thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="font-medium">{u.name}</td>
                      <td className="text-muted">{u.email}</td>
                      <td><Tag tone={u.role === "admin" ? "accent" : "neutral"}>{u.role}</Tag></td>
                      <td className="text-right">
                        {String(u.id) !== user.id ? (
                          <ActionButton className="btn btn-ghost px-2 text-xs text-bad" action={deleteUser.bind(null, u.id)} confirm={`Delete ${u.email}?`}>
                            Remove
                          </ActionButton>
                        ) : (
                          <span className="text-xs text-subtle">you</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <h3 className="mb-3 text-[13px] font-medium">Add a user</h3>
              <NewUserForm />
            </div>
          </div>
        </section>
      ) : null}
    </>
  );
}
