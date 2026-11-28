import { PageHeader } from "@/components/ui";
import { ActionButton } from "@/components/action-button";
import { getDevices } from "@/lib/queries";
import { trustAllOnline } from "@/app/actions";
import { DeviceTable } from "./table";

export const metadata = { title: "Devices" };

export default async function DevicesPage() {
  const devices = await getDevices();
  return (
    <>
      <PageHeader title="Devices" description="Every device discovered on the LAN by ARP and ICMP sweeps">
        <a className="btn" href="/api/export/devices">Export CSV</a>
        <ActionButton action={trustAllOnline} confirm="Mark every online device as trusted?">
          Trust all online
        </ActionButton>
      </PageHeader>
      <DeviceTable devices={JSON.parse(JSON.stringify(devices))} admin />
    </>
  );
}
