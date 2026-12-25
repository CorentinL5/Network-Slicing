import type { Device, Port } from "./model.ts";

export const MAX_GENERIC_PORTS = 64;
export const MAX_CISCO_UPLINKS = 8;
export type UplinkType = "Gi" | "Te";
export interface GenericPortLayout {
  count: number;
  uplinkCount: number;
  uplinkType: UplinkType;
}

const genericSwitchVendors = new Set(["huawei", "h3c", "aruba", "juniper", "alcatel", "unifi", "omada"]);
const genericCiscoSwitch = /^Catalyst L2 \((\d+) ports(?: \+ (\d+) (Gi|Te))?\)$/;
const genericCiscoRouter = /^ISR IOS XE \((\d+) ports\)$/;
const genericFortigate = /^FortiGate générique \((\d+) ports\)$/;
const genericUnmanaged = /^Switch non manageable · (\d+) ports$/;

export function getGenericPortLayout(device: Device): GenericPortLayout | undefined {
  let match: RegExpMatchArray | null = null;
  if (device.vendor === "cisco" && device.kind === "switch") match = device.model?.match(genericCiscoSwitch) ?? null;
  else if (device.vendor === "cisco" && device.kind === "router") match = device.model?.match(genericCiscoRouter) ?? null;
  else if (device.vendor === "fortinet" && device.kind === "firewall") match = device.model?.match(genericFortigate) ?? null;
  else if (device.vendor === "generic-unmanaged" && device.kind === "switch") match = device.model?.match(genericUnmanaged) ?? null;
  else if (genericSwitchVendors.has(device.vendor) && device.kind === "switch" && !device.model) {
    if (!device.ports.length || device.ports.length > MAX_GENERIC_PORTS) return undefined;
    return { count: device.ports.length, uplinkCount: 0, uplinkType: "Gi" };
  }
  if (!match) return undefined;
  const count = Number(match[1]);
  const uplinkCount = Number(match[2] ?? 0);
  if (!validCounts(count, uplinkCount)) return undefined;
  return { count, uplinkCount, uplinkType: match[3] === "Te" ? "Te" : "Gi" };
}

function validCounts(count: number, uplinkCount: number) {
  return Number.isInteger(count) && count >= 1 && Number.isInteger(uplinkCount) &&
    uplinkCount >= 0 && uplinkCount <= MAX_CISCO_UPLINKS && count + uplinkCount <= MAX_GENERIC_PORTS;
}

export function canResizePorts(device: Device) {
  return getGenericPortLayout(device) !== undefined;
}

function portNames(device: Device, layout: GenericPortLayout): string[] {
  const { count, uplinkCount, uplinkType } = layout;
  const access = Array.from({ length: count }, (_, i) => {
    switch (device.vendor) {
      case "cisco": return device.kind === "router" ? `GigabitEthernet0/0/${i}` : `GigabitEthernet1/0/${i + 1}`;
      case "fortinet": return `port${i + 1}`;
      case "huawei": return `GigabitEthernet0/0/${i + 1}`;
      case "h3c": return `GigabitEthernet1/0/${i + 1}`;
      case "aruba":
      case "alcatel": return `1/1/${i + 1}`;
      case "juniper": return `ge-0/0/${i}`;
      default: return `Port${i + 1}`;
    }
  });
  return [...access, ...Array.from({ length: uplinkCount }, (_, i) =>
    `${uplinkType === "Te" ? "TenGigabitEthernet" : "GigabitEthernet"}1/1/${i + 1}`)];
}

export function hasValidGenericPorts(device: Device): boolean {
  const layout = getGenericPortLayout(device);
  if (!layout) return false;
  const names = portNames(device, layout);
  return names.length === device.ports.length && names.every((name, i) => device.ports[i].name === name);
}

function defaultPort(device: Device, name: string): Port {
  const unmanaged = device.vendor === "generic-unmanaged";
  const routed = device.kind === "router" || device.vendor === "fortinet";
  return {
    name, mode: routed ? "routed" : "access", vlan: 1,
    allowedVlans: device.vendor === "fortinet" ? "" : "1",
    address: "", prefix: 24, enabled: unmanaged,
  };
}

export function resizeDevicePorts(device: Device, count: number, uplinkCount = 0, uplinkType: UplinkType = "Gi"): Device {
  if (!canResizePorts(device) || !validCounts(count, uplinkCount) ||
      !["Gi", "Te"].includes(uplinkType) ||
      (uplinkCount > 0 && !(device.vendor === "cisco" && device.kind === "switch"))) {
    throw new Error("Disposition de ports non prise en charge.");
  }
  const layout = { count, uplinkCount, uplinkType };
  const existing = new Map(device.ports.map((p) => [p.name, p]));
  const ports = portNames(device, layout).map((name) => existing.get(name) ?? defaultPort(device, name));
  let model = device.model;
  if (device.vendor === "cisco") {
    model = device.kind === "switch"
      ? `Catalyst L2 (${count} ports${uplinkCount ? ` + ${uplinkCount} ${uplinkType}` : ""})`
      : `ISR IOS XE (${count} ports)`;
  } else if (device.vendor === "fortinet") model = `FortiGate générique (${count} ports)`;
  else if (device.vendor === "generic-unmanaged") model = `Switch non manageable · ${count} ports`;
  return { ...device, model, ports };
}
