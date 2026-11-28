import Link from "next/link";
import { PageHeader, Empty, ActionStatus } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { getActions, getBlockedAddresses, getDevices } from "@/lib/queries";
import { getSetting } from "@/lib/settings";
import { requireUser } from "@/lib/session";
import { timeAgo, deviceLabel } from "@/lib/net";
import { cancelAction, setArpProtection, unblockIp } from "@/app/actions";
import { BlockForm } from "./block-form";

export const metadata = { title: "Defence" };

type ArpProtection = { enabled: boolean; gateway_ip: string; mac: string | null; updatedAt: string };

const ACTION_LABEL: Record<string, string> = {
  block: "Block",
  unblock: "Unblock",
  arp_protect: "Pin gateway ARP",
  arp_unprotect: "Unpin gateway ARP",
};

export default async function DefencePage() {
  const [user, devices, history, arp, blocked] = await Promise.all([
    requireUser(),
    getDevices(),
    getActions(["block", "unblock", "arp_protect", "arp_unprotect"], 30),
    getSetting<ArpProtection>("arp_protection"),
    getBlockedAddresses(),
  ]);
  const admin = user.role === "admin";
  const gateway = devices.find((d) => d.isGateway);
  const trusted = devices.filter((d) => d.trusted).length;
  const pendingArp = history.find((h) => h.type.startsWith("arp_") && (h.status === "pending" || h.status === "running"));

  return (
    <>
      <PageHeader title="Defence" description="Respond to attacks: firewall blocking, gateway ARP protection and the trusted-device list" />

      {!admin ? (
        <div className="card mb-4 flex flex-wrap items-center gap-3 border-l-4 border-l-[var(--color-warn)] px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-medium">You are signed in as a viewer</div>
            <div className="text-[13px] text-muted">
              Viewers can see attacks but cannot block them. Ask an administrator to make you an admin in Settings → Users.
            </div>
          </div>
          <Link href="/dashboard/settings" className="btn">Open Settings</Link>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card p-5">
          <h2 className="card-title">Gateway ARP protection</h2>
          <div className="mt-3 flex items-center gap-2">
            <span className={`size-2 rounded-full ${arp?.enabled ? "bg-ok" : "bg-subtle"}`} />
            <span className="text-lg font-semibold">{arp?.enabled ? "Enabled" : "Disabled"}</span>
          </div>
          <p className="mt-2 text-xs text-muted">
            Pins a static ARP entry for the gateway on the agent machine so a spoofed ARP reply cannot replace it.
          </p>
          {gateway ? (
            <div className="mt-3 rounded-lg bg-panel-2 px-3 py-2 text-xs">
              <div className="flex justify-between"><span className="text-muted">Gateway</span><span className="mono">{gateway.ip}</span></div>
              <div className="mt-1 flex justify-between"><span className="text-muted">MAC</span><span className="mono">{arp?.mac ?? gateway.mac}</span></div>
            </div>
          ) : (
            <p className="mt-3 text-xs text-warn">No gateway discovered yet.</p>
          )}
          {admin && gateway ? (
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

        <section className="card p-5">
          <h2 className="card-title">Block an attacker</h2>
          <p className="mt-2 text-xs text-muted">
            The agent adds an iptables rule that drops all traffic from the address. Use it for attackers that are not in the device list.
          </p>
          {admin ? <BlockForm /> : <p className="mt-4 text-xs text-subtle">Only administrators can block.</p>}
        </section>

        <section className="card p-5">
          <h2 className="card-title">Trusted list</h2>
          <div className="mt-3 text-[26px] leading-none font-semibold tabular-nums">
            {trusted}
            <span className="text-sm font-normal text-muted"> / {devices.length} devices</span>
          </div>
          <p className="mt-2 text-xs text-muted">
            Devices not on the list raise an “Unknown device” alert when they join, and trusted devices are excluded from flood and scan alerts.
          </p>
          <Link href="/dashboard/devices" className="btn mt-4">Manage devices</Link>
        </section>
      </div>

      <section className="card mt-4 overflow-hidden">
        <div className="card-head"><h2 className="card-title">Blocked addresses</h2></div>
        {blocked.length ? (
          <table className="table">
            <thead><tr><th>IP address</th><th>Device</th><th>MAC</th><th>Blocked</th>{admin ? <th /> : null}</tr></thead>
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
                  <td className="text-muted">{timeAgo(b.completedAt)} · {b.createdBy}</td>
                  {admin ? (
                    <td className="text-right"><ActionButton className="btn px-2 text-xs" action={unblockIp.bind(null, b.ip)}>Unblock</ActionButton></td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty title="Nothing is blocked" />
        )}
      </section>

      <section className="card mt-4 overflow-hidden">
        <div className="card-head"><h2 className="card-title">Command history</h2></div>
        {history.length ? (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Command</th><th>Target</th><th>Status</th><th>Result</th><th>By</th><th>When</th>{admin ? <th /> : null}</tr></thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id}>
                    <td className="font-medium">{ACTION_LABEL[h.type] ?? h.type}</td>
                    <td className="mono">{h.target}</td>
                    <td><ActionStatus status={h.status} /></td>
                    <td className="max-w-[280px] truncate text-xs text-muted">{resultText(h.result)}</td>
                    <td className="text-xs text-muted">{h.createdBy}</td>
                    <td className="whitespace-nowrap text-muted">{timeAgo(h.createdAt)}</td>
                    {admin ? (
                      <td className="text-right">
                        {h.status === "pending" ? (
                          <ActionButton className="btn btn-ghost px-2 text-xs" action={cancelAction.bind(null, h.id)}>Cancel</ActionButton>
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
