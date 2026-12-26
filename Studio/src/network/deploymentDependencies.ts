import { siteFor } from "./audit.ts";
import { ipv4ToNumber, type Device } from "./model.ts";
import type { NetworkNode, Topology } from "./projects.ts";
import { listDhcpLeases } from "./simulation.ts";
import { contains } from "./validation.ts";

export interface DeploymentDependency {
  consumer: string;
  provider?: string;
  target: string;
  reason: string;
  phase: "configuration" | "verification";
}

const order: Record<Device["kind"], number> = {
  switch: 0,
  router: 1,
  firewall: 1,
  server: 2,
  nas: 2,
  ap: 3,
  pc: 4,
};

/** Infer dependencies from declared links and service references. External services remain explicit. */
export function buildDeploymentDependencies(topology: Topology) {
  const nodes = new Map(topology.nodes.map((node) => [node.id, node]));
  const dependencies: DeploymentDependency[] = [];
  const keys = new Set<string>();
  const sites = new Map(topology.nodes.map((node) => [node.id, siteFor(topology, node.data).id]));
  const addresses = new Map<string, NetworkNode[]>();
  function addAddress(address: string | undefined, node: NetworkNode) {
    if (!address) return;
    const matches = addresses.get(address) ?? [];
    if (!matches.includes(node)) matches.push(node);
    addresses.set(address, matches);
  }
  for (const node of topology.nodes) {
    addAddress(node.data.management?.address, node);
    for (const port of node.data.ports.filter((port) => port.enabled)) {
      addAddress(port.address, node);
      for (const sub of port.subinterfaces ?? [])
        if (sub.enabled) addAddress(sub.address, node);
    }
  }

  function add(dependency: DeploymentDependency) {
    if (dependency.provider === dependency.consumer) return;
    const key = JSON.stringify(dependency);
    if (!keys.has(key)) {
      dependencies.push(dependency);
      keys.add(key);
    }
  }
  function reference(
    consumer: NetworkNode,
    address: string | undefined,
    reason: string,
    phase: DeploymentDependency["phase"],
    service?: (device: Device) => boolean,
  ) {
    if (!address) return;
    const all = addresses.get(address) ?? [];
    const local = all.filter((node) => sites.get(node.id) === sites.get(consumer.id));
    const candidates = local.length ? local : all;
    const provider = candidates.length === 1 && (!service || service(candidates[0].data))
      ? candidates[0] : undefined;
    add({
      consumer: consumer.id,
      provider: provider?.id,
      target: provider?.data.hostname ?? address,
      reason,
      phase: provider ? phase : "verification",
    });
  }

  for (const edge of topology.edges) {
    const first = nodes.get(edge.source);
    const second = nodes.get(edge.target);
    if (!first || !second) continue;
    const a = first.data.ports.find((port) => port.name === edge.sourceHandle);
    const b = second.data.ports.find((port) => port.name === edge.targetHandle);
    if (!a?.enabled || !b?.enabled) continue;
    if (first.data.ospf && second.data.ospf && a.ospfArea !== undefined && a.ospfArea === b.ospfArea &&
        a.address && b.address) {
      try {
        if (contains(a, b.address) && contains(b, a.address)) {
          const reason = `Voisin OSPF potentiel, aire ${a.ospfArea}`;
          add({ consumer: first.id, provider: second.id, target: second.data.hostname, reason, phase: "verification" });
          add({ consumer: second.id, provider: first.id, target: first.data.hostname, reason, phase: "verification" });
        }
      } catch {
        // Invalid addressing is already reported by design validation.
      }
    }
    const firstRank = order[first.data.kind], secondRank = order[second.data.kind];
    if (firstRank === secondRank) continue;
    const [provider, consumer] = firstRank < secondRank ? [first, second] : [second, first];
    if (!["switch", "router", "firewall"].includes(provider.data.kind)) continue;
    add({
      consumer: consumer.id, provider: provider.id, target: provider.data.hostname,
      reason: "Liaison réseau active à préparer", phase: "configuration",
    });
  }

  const leases = new Map<string, string>();
  // The simulator covers direct pools and eligible Cisco DHCP relays. Missing leases remain unknown.
  try {
    for (const lease of listDhcpLeases(topology))
      if (lease.address) leases.set(lease.hostname, lease.address);
  } catch {
    // Invalid topology already appears in the design diagnostics.
  }
  const dhcpPools = topology.nodes.flatMap((node) =>
    (node.data.dhcpPools ?? []).map((pool) => ({ node, pool })));
  for (const node of topology.nodes) {
    const device = node.data;
    const gatewayPhase = ["server", "nas", "ap", "pc"].includes(device.kind)
      ? "configuration" : "verification";
    reference(node, device.management?.gateway, "Passerelle de gestion", gatewayPhase);
    for (const port of device.ports.filter((port) => port.enabled)) {
      reference(node, port.gateway, "Passerelle IPv4", gatewayPhase);
      reference(node, port.dhcpRelay, "Relais DHCP", "verification", (d) => Boolean(d.dhcpPools?.length));
    }
    for (const route of device.routes ?? [])
      reference(node, route.nextHop, "Route statique", "verification");
    for (const relay of device.firewall?.relays ?? [])
      reference(node, relay.server, "Relais DHCP", "verification", (d) => Boolean(d.dhcpPools?.length));
    for (const member of device.firewall?.sdwan?.members ?? [])
      reference(node, member.gateway, "Passerelle SD-WAN", "verification");
    reference(node, device.firewall?.sdwan?.probeTarget, "Sonde SD-WAN", "verification");
    for (const pool of device.dhcpPools ?? [])
      reference(node, pool.dns, "DNS distribué par DHCP", "verification");
    for (const ssid of device.ssids ?? [])
      if (ssid.security?.endsWith("enterprise"))
        reference(node, ssid.radius, "Authentification RADIUS du SSID " + ssid.name, "configuration", (d) => Boolean(d.services?.radius));
    for (const address of device.services?.dns?.forwarders ?? [])
      reference(node, address, "Redirecteur DNS", "verification");
    for (const address of device.services?.ntp?.servers ?? [])
      reference(node, address, "Synchronisation NTP", "verification");
    reference(node, device.services?.syslog?.destination, "Collecteur Syslog", "verification");
    reference(node, device.services?.snmp?.manager, "Collecteur SNMP", "verification");
    for (const neighbor of device.bgp?.neighbors ?? [])
      reference(node, neighbor.address, "Voisin BGP", "verification");
    for (const tunnel of device.firewall?.vpn ?? [])
      reference(node, tunnel.remoteGateway, "Tunnel VPN " + tunnel.name, "verification");
    if (device.vendor === "unifi" || device.vendor === "omada")
      add({ consumer: node.id, target: device.vendor === "unifi" ? "UniFi Network" : "Omada Controller", reason: "Contrôleur accessible et adopté", phase: "verification" });

    if (device.ports.some((port) => port.enabled && port.dhcp)) {
      const lease = leases.get(device.hostname);
      const candidates = lease ? dhcpPools.filter(({ node: server, pool }) => {
        if (sites.get(server.id) !== sites.get(node.id)) return false;
        try {
          const value = ipv4ToNumber(lease);
          return value >= ipv4ToNumber(pool.first) && value <= ipv4ToNumber(pool.last);
        } catch { return false; }
      }) : [];
      const provider = candidates.length === 1 ? candidates[0].node : undefined;
      add({
        consumer: node.id, provider: provider?.id, target: provider?.data.hostname ?? "Serveur DHCP à identifier",
        reason: "Attribution des adresses IP", phase: provider ? "configuration" : "verification",
      });
    }
  }
  for (const link of topology.siteLinks ?? []) {
    const a = nodes.get(link.source), b = nodes.get(link.target);
    if (!a || !b) continue;
    add({ consumer: a.id, provider: b.id, target: b.data.hostname, reason: "Liaison intersite " + link.transport, phase: "verification" });
    add({ consumer: b.id, provider: a.id, target: a.data.hostname, reason: "Liaison intersite " + link.transport, phase: "verification" });
  }

  const remaining = new Set(nodes.keys());
  const ordered: string[] = [];
  const stages = new Map<string, number>();
  const incoming = new Map<string, Set<string>>();
  for (const { consumer, provider, phase } of dependencies) {
    if (phase !== "configuration" || !provider) continue;
    const parents = incoming.get(consumer) ?? new Set<string>();
    parents.add(provider);
    incoming.set(consumer, parents);
  }
  const compare = (a: string, b: string) => {
    const left = nodes.get(a)!.data, right = nodes.get(b)!.data;
    return order[left.kind] - order[right.kind] || left.hostname.localeCompare(right.hostname) || a.localeCompare(b);
  };
  let stage = 1;
  while (remaining.size) {
    const ready = [...remaining].filter((id) =>
      [...(incoming.get(id) ?? [])].every((provider) => !remaining.has(provider)),
    ).sort(compare);
    if (!ready.length) break;
    for (const id of ready) {
      ordered.push(id);
      stages.set(id, stage);
      remaining.delete(id);
    }
    stage++;
  }
  const unresolved = [...remaining].sort(compare);
  return { dependencies, ordered: [...ordered, ...unresolved], stages, unresolved };
}
