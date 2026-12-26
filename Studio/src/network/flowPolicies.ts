import { siteFor } from "./audit.ts";
import { escapeCsvCell } from "./ipam.ts";
import { numberToIpv4, type Address, type Device, type FirewallSettings } from "./model.ts";
import type { Topology } from "./projects.ts";
import { contains, networkOf, validIdentifier, validateHost, validateNetwork } from "./validation.ts";
import { fortigateAdapter } from "../vendors/fortigate.ts";

export const standardFlowServices = ["HTTPS", "HTTP", "DNS", "NTP", "PING", "SSH", "SMTP", "RDP"] as const;
export type FlowService = typeof standardFlowServices[number];
export interface FlowIntent {
  name: string;
  from: string;
  to: string;
  action: "accept" | "deny";
  services: FlowService[];
  internet: boolean;
  nat: boolean;
}
type Policy = FirewallSettings["policies"][number];
interface PolicyRow {
  site: string;
  device: string;
  position: number;
  rule: string;
  from: string;
  to: string;
  source: string;
  destination: string;
  services: string;
  action: string;
  nat: string;
}

export function policyMatrix(topology: Topology): PolicyRow[] {
  return topology.nodes.flatMap(({ data }) => {
    const site = siteFor(topology, data).name;
    const objects = new Map((data.firewall?.objects ?? []).map((object) => [object.name, `${object.address}/${object.prefix}`]));
    for (const vip of data.firewall?.vips ?? [])
      objects.set(vip.name, `${vip.externalIp}:${vip.externalPort} → ${vip.mappedIp}:${vip.mappedPort}`);
    const zone = (port: string) => {
      const match = data.ports.find((item) => item.name === port);
      return match?.zone ? `${port} (${match.zone})` : port;
    };
    return [
      ...(data.firewall?.policies ?? []).map((policy, index) => ({
        site, device: data.hostname, position: index + 1, rule: policy.name,
        from: zone(policy.from), to: zone(policy.to),
        source: objects.get(policy.source) ?? policy.source,
        destination: objects.get(policy.destination) ?? policy.destination,
        services: policy.services.join(", "), action: policy.action, nat: policy.nat ? "source NAT" : "—",
      })),
      ...(data.acls ?? []).flatMap((acl) => acl.rules.map((rule, index) => ({
        site, device: data.hostname, position: index + 1, rule: acl.name,
        from: data.ports.filter((port) => port.aclIn === acl.name).map((port) => port.name).join(", ") || "Unbound ACL",
        to: "—", source: `${rule.source.address}/${rule.source.prefix}`,
        destination: `${rule.destination.address}/${rule.destination.prefix}`,
        services: rule.protocol + (rule.destinationPort !== undefined ? `/${rule.destinationPort}` : ""), action: rule.action, nat: "—",
      }))),
    ];
  });
}

export function policyCsv(topology: Topology) {
  const rows = [
    ["Site", "Device", "Order", "Rule", "Ingress", "Egress", "Source", "Destination", "Service", "Action", "NAT"],
    ...policyMatrix(topology).map((row) => [row.site, row.device, row.position, row.rule, row.from, row.to, row.source, row.destination, row.services, row.action, row.nat]),
  ];
  return rows.map((row) => row.map(escapeCsvCell).join(",")).join("\r\n") + "\r\n";
}

function covers(container: Address, item: Address) {
  try {
    validateNetwork(container.address, container.prefix);
    return container.prefix <= item.prefix && contains(container, item.address);
  } catch { return false; }
}

/** Translate a bounded IPv4 zone intent to an append-only FortiGate rule in the design. */
export function createFlowIntent(device: Device, intent: FlowIntent) {
  if (device.vendor !== "fortinet" || device.kind !== "firewall")
    throw new Error("Guided flow creation is available for FortiGate IPv4.");
  const from = device.ports.find((port) => port.name === intent.from && port.enabled);
  const to = device.ports.find((port) => port.name === intent.to && port.enabled);
  if (!from || !to || from.name === to.name || !from.address || !to.address)
    throw new Error("Choose two distinct enabled interfaces with IPv4 addresses.");
  if (!validIdentifier(intent.name) || (device.firewall?.policies ?? []).some((rule) => rule.name === intent.name))
    throw new Error("Use a unique rule name (letters, digits, hyphens, underscores).");
  if (!["accept", "deny"].includes(intent.action) || intent.services.length < 1 ||
      intent.services.some((service) => !standardFlowServices.includes(service)))
    throw new Error("Choose at least one explicit supported service.");
  if (intent.internet && to.zone !== "wan")
    throw new Error("Internet destinations are only available on a WAN interface.");
  if (intent.nat && (intent.action !== "accept" || to.zone !== "wan"))
    throw new Error("Source NAT requires an allowed flow towards WAN.");
  if (intent.action === "accept" && from.zone === "wan")
    throw new Error("Use the advanced firewall editor for inbound publication and VIP rules.");
  if (from.prefix === 0 || (!intent.internet && to.prefix === 0))
    throw new Error("Choose scoped interface networks.");
  validateHost(from.address, from.prefix);
  validateHost(to.address, to.prefix);
  const source: Address = { address: numberToIpv4(networkOf(from.address, from.prefix)), prefix: from.prefix };
  const destination: Address = intent.internet ? { address: "0.0.0.0", prefix: 0 } :
    { address: numberToIpv4(networkOf(to.address, to.prefix)), prefix: to.prefix };
  const firewall: FirewallSettings = structuredClone(device.firewall ?? { objects: [], policies: [], vips: [], vpn: [], relays: [] });
  const objects = new Map(firewall.objects.map((object) => [object.name, object]));
  function networkObject(address: Address, label: string) {
    if (address.address === "0.0.0.0" && address.prefix === 0) return "all";
    const match = firewall.objects.find((object) => object.address === address.address && object.prefix === address.prefix);
    if (match) return match.name;
    const occupied = new Set([...firewall.objects.map((object) => object.name), ...firewall.vips.map((vip) => vip.name)]);
    let name = `NS-${label}`, suffix = 2;
    while (occupied.has(name)) name = `NS-${label}-${suffix++}`;
    const object = { name, ...address };
    firewall.objects.push(object);
    objects.set(name, object);
    return name;
  }
  const policy: Policy = { name: intent.name, from: from.name, to: to.name,
    source: networkObject(source, "source"), destination: networkObject(destination, "destination"),
    services: [...new Set(intent.services)], action: intent.action, nat: intent.nat };
  function addressFor(name: string) {
    return name === "all" ? { address: "0.0.0.0", prefix: 0 } : objects.get(name);
  }
  const overlaps: string[] = [];
  for (const previous of firewall.policies) {
    if (previous.from !== policy.from || previous.to !== policy.to) continue;
    const a = addressFor(previous.source), b = addressFor(previous.destination);
    if (!a || !b) {
      overlaps.push(previous.name + " (VIP or unresolved object)");
      continue;
    }
    const intersects = (left: Address, right: Address) => covers(left, right) || covers(right, left);
    const serviceOverlap = previous.services.includes("ALL") || policy.services.some((service) => previous.services.includes(service));
    if (!intersects(a, source) || !intersects(b, destination) || !serviceOverlap) continue;
    if (covers(a, source) && covers(b, destination) &&
        (previous.services.includes("ALL") || policy.services.every((service) => previous.services.includes(service))))
      throw new Error(`The existing rule ${previous.name} already covers this flow. Review the rule order in the advanced editor.`);
    overlaps.push(previous.name);
  }
  firewall.policies.push(policy);
  // Reuse the vendor's complete validation rather than trusting UI input.
  fortigateAdapter.generate({ ...device, firewall });
  return { firewall, policy, source, destination, overlaps };
}
