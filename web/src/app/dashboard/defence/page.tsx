import Link from "next/link";
import { PageHeader, Empty, ActionStatus, Tag } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { SecurityPosturePanel } from "@/components/security-posture";
import { getActions, getAgentStatus, getBlockedAddresses, getDevices, getSecurityAuditData } from "@/lib/queries";
import { getAutoDefencePolicy } from "@/lib/defence-engine";
import { getSetting } from "@/lib/settings";
import { requireUser } from "@/lib/session";
import { currentUid } from "@/lib/tenant";
import { timeAgo, deviceLabel } from "@/lib/net";
import { cancelAction, setArpProtection, unblockIp } from "@/app/actions";
import { AutoDefenceForm } from "./auto-defence-form";
import { BlockForm } from "./block-form";

export const metadata = { title: "Defence" };

type ArpProtection = { enabled: boolean; gateway_ip: string; mac: string | null; updatedAt: string };

const ACTION_LABEL: Record<string, string> = {
  block: "Block",
  unblock: "Unblock",
  arp_protect: "Pin gateway ARP",
  arp_unprotect: "Unpin gateway ARP",
};

function expiresLabel(iso: string | null) {
  if (!iso) return <Tag tone="neutral">Permanent</Tag>;
  const mins = Math.max(0, Math.round((Date.parse(iso) - Date.now()) / 60_000));
  if (mins === 0) return <Tag tone="warn">Expiring soon</Tag>;
  const text = mins >= 60 ? `${Math.round(mins / 60)}h left` : `${mins}m left`;
  return <Tag tone="accent">{text}</Tag>;
}

export default async function DefencePage() {
  const uid = await currentUid();
  const [, devices, history, arp, blocked, autoPolicy, audit, agentStatus] = await Promise.all([
    requireUser(),
    getDevices(),
    getActions(["block", "unblock", "arp_protect", "arp_unprotect"], 30),
    getSetting<ArpProtection>("arp_protection", uid),
    getBlockedAddresses(),
    getAutoDefencePolicy(uid),
    getSecurityAuditData(),
    getAgentStatus(),
  ]);
  const gateway = devices.find((d) => d.isGateway);
  const trusted = devices.filter((d) => d.trusted).length;
  const pendingArp = history.find((h) => h.type.startsWith("arp_") && (h.status === "pending" || h.status === "running"));

  return (
    <>
      <PageHeader title="Defence" description="Respond to attacks: firewall blocking, auto-quarantine playbooks, gateway ARP pinning, and posture drift" />

      {!agentStatus.online ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warn/30 bg-warn-soft/60 px-4 py-2.5 text-xs">
          <span className="text-fg">Your agent is currently offline. Firewall and ARP commands queue now and execute on next check-in.</span>
          <Link href="/dashboard/setup" className="font-semibold text-accent underline">Connect agent</Link>
        </div>
      ) : null}

      <div className="grid gap-3 sm:gap-4 md:grid-cols-2 xl:grid-cols-4">
        <section className="card p-4 sm:p-5">
          <h2 className="card-title">Gateway ARP protection</h2>
          <div className="mt-3 flex items-center gap-2">
            <span className={`size-2 rounded-full ${arp?.enabled ? "bg-ok" : "bg-subtle"}`} />
            <span className="text-lg font-semibold">{arp?.enabled ? "Enabled" : "Disabled"}</span>
          </div>
          <p className="mt-2 text-xs text-muted">
            Pins a static ARP entry for the gateway on a Linux agent so spoofed ARP replies cannot overwrite it.
          </p>
          {gateway ? (
            <div className="mt-3 rounded-lg bg-panel-2 px-3 py-2 text-xs">
              <div className="flex justify-between"><span className="text-muted">Gateway</span><span className="mono">{gateway.ip}</span></div>
              <div className="mt-1 flex justify-between"><span className="text-muted">MAC</span><span className="mono">{arp?.mac ?? gateway.mac}</span></div>
            </div>
          ) : (
            <p className="mt-3 text-xs text-warn">No gateway discovered yet.</p>
          )}
          {gateway ? (
            <div className="mt-4">
              {pendingArp ? (
                <span className="text-xs text-muted">Waiting for the agent…</span>
              ) : (
                <ActionButton
                  className={arp?.enabled ? "btn" : "btn btn-primary"}
                  action={setArpProtection.bind(null, !arp?.enabled, gateway.ip)}
                >
                  {arp?.enabled ? "Disable protection" : "Enable protection"}
                </ActionButton>
              )}
            </div>
          ) : null}
        </section>

        <section className="card p-4 sm:p-5">
          <h2 className="card-title">Block an attacker</h2>
          <p className="mt-2 text-xs text-muted">
            Adds an OS firewall rule (iptables on Linux, Windows Firewall on Windows). Choose a timed quarantine or permanent block.
          </p>
          <BlockForm />
        </section>

        <section className="card p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="card-title">Auto-Quarantine Playbook</h2>
            <Tag tone={autoPolicy.enabled ? "ok" : "neutral"}>{autoPolicy.enabled ? "Armed" : "Off"}</Tag>
          </div>
          <AutoDefenceForm initial={autoPolicy} />
        </section>

        <section className="card p-4 sm:p-5">
          <h2 className="card-title">Trusted list</h2>
          <div className="mt-3 text-[26px] leading-none font-semibold tabular-nums">
            {trusted}
            <span className="text-sm font-normal text-muted"> / {devices.length} devices</span>
          </div>
          <p className="mt-2 text-xs text-muted">
            Untrusted hosts raise “Unknown device” alerts when joining, and trusted devices are excluded from flood/scan alerts and auto-quarantine.
          </p>
          <Link href="/dashboard/devices" className="btn mt-4">Manage devices</Link>
        </section>
      </div>

      <div className="mt-3 sm:mt-4">
        <SecurityPosturePanel audit={audit} />
      </div>

      <section className="card mt-3 overflow-hidden sm:mt-4">
        <div className="card-head"><h2 className="card-title">Blocked addresses</h2></div>
        {blocked.length ? (
          <>
            <ul className="divide-y divide-line md:hidden">
              {blocked.map((b) => (
                <li key={b.ip} className="space-y-2 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="mono text-[14px] font-semibold">{b.ip}</span>
                    {expiresLabel(b.expiresAt)}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                    {b.deviceId ? (
                      <Link className="font-medium text-fg hover:underline" href={`/dashboard/devices/${b.deviceId}`}>{deviceLabel(b)}</Link>
                    ) : (
                      <span>Not in device list</span>
                    )}
                    {b.mac ? <span className="mono break-all">{b.mac}</span> : null}
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-0.5 text-xs text-muted">
                    <span>{timeAgo(b.completedAt)} · {b.createdBy}</span>
                    <ActionButton className="btn px-3 py-1.5 text-xs" action={unblockIp.bind(null, b.ip, b.mac)}>Unblock</ActionButton>
                  </div>
                </li>
              ))}
            </ul>

            <div className="hidden overflow-x-auto md:block">
              <table className="table">
                <thead><tr><th>IP address</th><th>Device</th><th>MAC</th><th>Expiry</th><th>Blocked</th><th /></tr></thead>
                <tbody>
                  {blocked.map((b) => (
                    <tr key={b.ip}>
                      <td className="mono">{b.ip}</td>
                      <td>
                        {b.deviceId ? (
                          <Link className="hover:underline" href={`/dashboard/devices/${b.deviceId}`}>{deviceLabel(b)}</Link>
                        ) : (
                          <span className="text-muted">Not in device list</span>
                        )}
                      </td>
                      <td className="mono text-muted">{b.mac ?? "—"}</td>
                      <td>{expiresLabel(b.expiresAt)}</td>
                      <td className="text-muted">{timeAgo(b.completedAt)} · {b.createdBy}</td>
                      <td className="text-right"><ActionButton className="btn px-2 text-xs" action={unblockIp.bind(null, b.ip, b.mac)}>Unblock</ActionButton></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <Empty title="Nothing is blocked" />
        )}
      </section>

      <section className="card mt-3 overflow-hidden sm:mt-4">
        <div className="card-head"><h2 className="card-title">Command history</h2></div>
        {history.length ? (
          <>
            <ul className="divide-y divide-line md:hidden">
              {history.map((h) => (
                <li key={h.id} className="space-y-1.5 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13.5px] font-medium">{ACTION_LABEL[h.type] ?? h.type}</span>
                      <span className="mono text-xs text-muted">{h.target}</span>
                    </div>
                    <ActionStatus status={h.status} />
                  </div>
                  <p className="text-xs text-muted break-words">{resultText(h.result)}</p>
                  <div className="flex items-center justify-between gap-2 text-xs text-subtle">
                    <span>{h.createdBy} · {timeAgo(h.createdAt)}</span>
                    {h.status === "pending" || h.status === "running" ? (
                      <ActionButton className="btn btn-ghost px-2.5 py-1 text-xs" action={cancelAction.bind(null, h.id)}>Cancel</ActionButton>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>

            <div className="hidden overflow-x-auto md:block">
              <table className="table">
                <thead><tr><th>Command</th><th>Target</th><th>Status</th><th>Result</th><th>By</th><th>When</th><th /></tr></thead>
                <tbody>
                  {history.map((h) => (
                    <tr key={h.id}>
                      <td className="font-medium">{ACTION_LABEL[h.type] ?? h.type}</td>
                      <td className="mono">{h.target}</td>
                      <td><ActionStatus status={h.status} /></td>
                      <td className="max-w-[280px] truncate text-xs text-muted">{resultText(h.result)}</td>
                      <td className="text-xs text-muted">{h.createdBy}</td>
                      <td className="whitespace-nowrap text-muted">{timeAgo(h.createdAt)}</td>
                      <td className="text-right">
                        {h.status === "pending" || h.status === "running" ? (
                          <ActionButton className="btn btn-ghost px-2 text-xs" action={cancelAction.bind(null, h.id)}>Cancel</ActionButton>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <Empty title="No commands yet" />
        )}
      </section>
    </>
  );
}

function resultText(r: unknown) {
  if (!r) return "—";
  if (typeof r === "string") return r;
  const o = r as Record<string, unknown>;
  return String(o.message ?? o.error ?? JSON.stringify(o));
}
