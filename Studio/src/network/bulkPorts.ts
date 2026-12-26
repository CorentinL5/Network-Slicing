import { vendors } from "../vendors/index.ts";
import { parsePortSelection } from "./quickSwitch.ts";
import type { Device, Port } from "./model.ts";

export interface BulkPortChange {
  selection: string;
  mode?: "access" | "trunk";
  accessVlan?: number;
  trunkVlans?: number[];
  enabled?: boolean;
}

export function canBulkEditPorts(device: Device): boolean {
  return device.kind === "switch" &&
    ["cisco", "huawei", "h3c", "aruba", "juniper", "alcatel"].includes(device.vendor);
}

export function previewBulkPorts(device: Device, change: BulkPortChange): { ports: Port[]; changed: string[] } {
  if (!canBulkEditPorts(device)) throw new Error("Unsupported switch.");
  if (!change.mode && change.accessVlan === undefined && change.trunkVlans === undefined && change.enabled === undefined)
    throw new Error("Choose at least one change.");
  if (change.mode !== undefined && !["access", "trunk"].includes(change.mode))
    throw new Error("Invalid port mode.");
  if ((change.accessVlan !== undefined && change.mode !== "access") ||
      (change.trunkVlans !== undefined && change.mode !== "trunk") ||
      (change.mode === "access" && change.accessVlan === undefined) ||
      (change.mode === "trunk" && !change.trunkVlans?.length))
    throw new Error("Choose VLANs for the selected mode.");
  const ids = new Set([1, ...device.vlans.map(v => v.id)]);
  const selectedVlans = change.mode === "access" ? [change.accessVlan!] : change.trunkVlans ?? [];
  if (selectedVlans.some(id => !Number.isInteger(id) || id < 1 || id > 4094 || !ids.has(id)) ||
      new Set(selectedVlans).size !== selectedVlans.length)
    throw new Error("Select distinct, defined VLANs.");
  const indexes = new Set(parsePortSelection(change.selection, device.ports.length));
  const protectedPorts = new Set([
    ...(device.bundles ?? []).flatMap(bundle => bundle.ports),
    ...(device.vrrp ?? []).map(group => group.interface),
    device.nat?.outside,
    ...(device.firewall?.policies ?? []).flatMap(policy => [policy.from, policy.to]),
    ...(device.firewall?.vips ?? []).map(vip => vip.interface),
    ...(device.firewall?.vpn ?? []).map(vpn => vpn.interface),
    ...(device.firewall?.relays ?? []).map(relay => relay.interface),
    ...(device.firewall?.sdwan?.members ?? []).map(member => member.interface),
  ]);
  const changed: string[] = [];
  const ports = device.ports.map((port, index) => {
    if (!indexes.has(index)) return port;
    const next = { ...port };
    if (change.enabled !== undefined) next.enabled = change.enabled;
    if (change.mode === "access") {
      next.mode = "access";
      next.vlan = change.accessVlan!;
      delete next.nativeVlan;
    }
    if (change.mode === "trunk") {
      next.mode = "trunk";
      next.allowedVlans = [...change.trunkVlans!].sort((a, b) => a - b).join(",");
    }
    if (JSON.stringify(next) === JSON.stringify(port)) return port;
    if (protectedPorts.has(port.name) || port.mode === "routed" || port.address || port.ipv6 ||
        port.gateway || port.dhcp || port.dhcpRelay || port.subinterfaces?.length ||
        port.ospfArea !== undefined || port.natRole || port.aclIn || port.zone || port.vrf || port.ipv6Advertisement)
      throw new Error("Protected port: " + port.name);
    if (change.mode === "trunk" && (next.portfast ||
        (next.nativeVlan !== undefined && !change.trunkVlans?.includes(next.nativeVlan))))
      throw new Error("Check PortFast or native VLAN on " + port.name);
    changed.push(port.name);
    return next;
  });
  // The adapter must accept the entire candidate before the caller can apply it.
  vendors[device.vendor].generate({ ...device, ports });
  return { ports, changed };
}
