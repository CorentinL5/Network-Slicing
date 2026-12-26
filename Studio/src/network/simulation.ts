import {
  ipv4ToNumber,
  numberToIpv4,
  type Device,
  type Port,
  type DhcpPool,
} from "./model.ts";
import { type Topology, type NetworkNode } from "./projects.ts";
import { ipv6Inventory, ipv6Network, parseIpv6, parseIpv6Cidr } from "./ipv6.ts";
import {
  contains,
  validateHost,
  validateDhcp,
  validateNetwork,
} from "./validation.ts";

export interface Diagnostic {
  severity: "error" | "warning";
  message: string;
}
interface Endpoint {
  node: NetworkNode;
  port: Port;
  tag: number;
  address: string;
  prefix: number;
  gateway?: string;
  dhcp?: boolean;
}
interface Hop {
  endpoint: Endpoint;
  next: Endpoint;
  tunnel?: boolean;
}
interface Translation { outside: Endpoint; original: Endpoint }
export interface SimulationResult {
  reachable: boolean;
  path: string[];
  message: string;
  status: "reachable" | "blocked" | "unknown";
  returnPath?: string[];
  decisions?: { device: string; method: string; nextHop: string }[];
}
const switching = (device: Device) =>
  device.kind === "switch" || device.kind === "ap";
const unmanaged = (device: Device) =>
  device.kind === "switch" && device.vendor === "generic-unmanaged";
const routing = (device: Device) =>
  device.kind === "router" || device.kind === "firewall";
const tags = (port: Port) =>
  port.allowedVlans.split(",").map((value) => Number(value.trim()));
function ingress(port: Port, tag: number): number | undefined {
  if (port.mode === "access") return tag === 0 ? port.vlan : undefined;
  if (port.mode === "trunk") {
    const vlan = tag || port.nativeVlan || 1;
    return tags(port).includes(vlan) ? vlan : undefined;
  }
}
function egress(port: Port, vlan: number): number | undefined {
  if (port.mode === "access") return port.vlan === vlan ? 0 : undefined;
  if (port.mode === "trunk" && tags(port).includes(vlan))
    return vlan === (port.nativeVlan ?? 1) ? 0 : vlan;
}
function endpoints(topology: Topology): Endpoint[] {
  return topology.nodes
    .filter((node) => !switching(node.data))
    .flatMap((node) =>
      node.data.ports
        .filter((port) => port.enabled)
        .flatMap((port) => [
          ...(port.address || port.dhcp
            ? [
                {
                  node,
                  port,
                  tag: 0,
                  address: port.address,
                  prefix: port.prefix,
                  gateway: port.gateway,
                  dhcp: port.dhcp,
                },
              ]
            : []),
          ...(port.subinterfaces ?? [])
            .filter((sub) => sub.enabled && sub.address)
            .map((sub) => ({
              node,
              port,
              tag: sub.vlan,
              address: sub.address,
              prefix: sub.prefix,
            })),
        ]),
    );
}
function endpointKey(e: Endpoint) {
  return JSON.stringify([e.node.id, e.port.name, e.tag]);
}
function linkPath(
  topology: Topology,
  source: Endpoint,
  target: Endpoint,
): string[] | undefined {
  if (source.node.id === target.node.id) return undefined;
  const queue = [
    {
      node: source.node.id,
      port: source.port.name,
      tag: source.tag,
      path: [source.node.id],
    },
  ];
  const visited = new Set<string>();
  const byId = new Map(topology.nodes.map((node) => [node.id, node]));
  for (let i = 0; i < queue.length; i++) {
    const state = queue[i],
      key = JSON.stringify([state.node, state.port, state.tag]);
    if (visited.has(key)) continue;
    visited.add(key);
    for (const edge of topology.edges) {
      let id: string, portName: string | null | undefined;
      if (edge.source === state.node && edge.sourceHandle === state.port) {
        id = edge.target;
        portName = edge.targetHandle;
      } else if (
        edge.target === state.node &&
        edge.targetHandle === state.port
      ) {
        id = edge.source;
        portName = edge.sourceHandle;
      } else continue;
      const device = byId.get(id),
        port = device?.data.ports.find((p) => p.name === portName);
      if (!device || !port?.enabled) continue;
      const path = [...state.path, id];
      if (
        id === target.node.id &&
        port.name === target.port.name &&
        state.tag === target.tag
      )
        return path;
      if (!switching(device.data)) continue;
      if (unmanaged(device.data)) {
        // The logical bridge preserves the frame tag without VLAN configuration.
        for (const next of device.data.ports) {
          if (next.enabled && next.name !== port.name)
            queue.push({ node: id, port: next.name, tag: state.tag, path });
        }
        continue;
      }
      const vlan = ingress(port, state.tag);
      if (vlan === undefined) continue;
      if (vlan !== 1 && !device.data.vlans.some((v) => v.id === vlan)) continue;
      for (const next of device.data.ports) {
        if (!next.enabled || next.name === port.name) continue;
        const tag = egress(next, vlan);
        if (tag !== undefined)
          queue.push({ node: id, port: next.name, tag, path });
      }
    }
  }
}

/** Check a directly connected IPv4 underlay through the modeled L2 switches. */
export function hasDirectIpv4Adjacency(topology: Topology, sourceId: string, sourcePort: string, targetId: string, targetPort: string): boolean {
  try {
    const all = endpoints(topology);
    const source = all.find(endpoint => endpoint.node.id === sourceId && endpoint.port.name === sourcePort && endpoint.tag === 0);
    const target = all.find(endpoint => endpoint.node.id === targetId && endpoint.port.name === targetPort && endpoint.tag === 0);
    return Boolean(source && target && source.address !== target.address && source.prefix === target.prefix &&
      contains(source, target.address) && contains(target, source.address) && linkPath(topology, source, target));
  } catch { return false; }
}
/** Check both directions of an IPv4 underlay using connected and static routes.
 * Transit is limited to plain routers with optional inbound IPv4 ACLs. Dynamic routing,
 * NAT, VRF and firewall transit require separate verification. The first egress must be the VPN WAN.
 */
export function hasRoutedVpnUnderlay(topology: Topology, sourceId: string, sourcePort: string, targetId: string, targetPort: string): boolean {
  try {

    const all = endpoints(topology);
    const source = all.find(e => e.node.id === sourceId && e.port.name === sourcePort && !e.tag && e.address);
    const target = all.find(e => e.node.id === targetId && e.port.name === targetPort && !e.tag && e.address);
    if (!source || !target || source.address === target.address) return false;
    if (hasDirectIpv4Adjacency(topology, sourceId, sourcePort, targetId, targetPort)) {
      return permitsIpsec(target, source.address, target.address) && permitsIpsec(source, target.address, source.address);
    }
    function direction(start: Endpoint, destination: Endpoint): boolean {
      let current = start;
      const visited = new Set<string>();
      while (current.node.id !== destination.node.id) {
        if (visited.has(current.node.id)) return false;
        visited.add(current.node.id);
        const device = current.node.data;
        if (current.port.vrf || device.bgp || device.ospf || device.nat || device.firewall?.sdwan || device.bundles?.length) return false;
        if (current !== start && (device.kind !== "router" || device.nat || device.bgp || device.ospf || device.vrrp?.length || device.bundles?.length)) return false;
        const interfaces = all.filter(e => e.node.id === current.node.id && e.address && !e.port.vrf);
        const connected = interfaces.filter(e => contains(e, destination.address)).sort((a, b) => b.prefix - a.prefix);
        const routes = (device.routes ?? []).filter(r => !r.vrf && contains({ address: r.network, prefix: r.prefix }, destination.address))
          .sort((a, b) => b.prefix - a.prefix || (a.distance ?? (device.vendor === "fortinet" ? 10 : 1)) - (b.distance ?? (device.vendor === "fortinet" ? 10 : 1)));
        const route = routes[0];
        let outgoing: Endpoint | undefined;
        let nextAddress: string;
        if (connected.length && (!route || connected[0].prefix >= route.prefix)) {
          if (connected.filter(e => e.prefix === connected[0].prefix).length !== 1) return false;
          outgoing = connected[0];
          nextAddress = destination.address;
        } else {
          if (!route) return false;
          const distance = (r: typeof route) => r.distance ?? (device.vendor === "fortinet" ? 10 : 1);
          if (routes.some(r => r.prefix === route.prefix && distance(r) === distance(route) && r.nextHop !== route.nextHop)) return false;
          const candidates = interfaces.filter(e => contains(e, route.nextHop)).sort((a, b) => b.prefix - a.prefix);
          if (!candidates.length || candidates.filter(e => e.prefix === candidates[0].prefix).length !== 1) return false;
          outgoing = candidates[0];
          nextAddress = route.nextHop;
        }
        if ((current === start && outgoing !== start) || outgoing.port.natRole) return false;
        const neighbors = all.filter(e => e.node.id !== current.node.id && e.address === nextAddress &&
          e.prefix === outgoing!.prefix && contains(outgoing!, e.address) && contains(e, outgoing!.address) && linkPath(topology, outgoing!, e));
        if (neighbors.length !== 1 || neighbors[0].port.natRole) return false;
        const neighbor = neighbors[0];
        // Require IKE, NAT-T and ESP in both directions. ACLs model IPv4 ingress only.
        if (!permitsIpsec(neighbor, start.address, destination.address)) return false;
        current = neighbor;
      }
      return endpointKey(current) === endpointKey(destination);
    }
    return direction(source, target) && direction(target, source);
  } catch { return false; }
}

function resolveEndpoints(topology: Topology): Endpoint[] {
  const list = endpoints(topology);
  const used = new Set(list.map((e) => e.address).filter(Boolean));
  for (const node of topology.nodes)
    if (node.data.management?.address) used.add(node.data.management.address);
  const pools = topology.nodes.flatMap((node) =>
    (node.data.dhcpPools ?? []).map((pool) => ({ node, pool })),
  );
  for (const client of list.filter((e) => e.dhcp && !e.address)) {
    for (const { node, pool } of pools) {
      let first: number, last: number;
      try {
        validateDhcp(node.data);
        first = ipv4ToNumber(pool.first);
        last = ipv4ToNumber(pool.last);
      } catch {
        continue;
      }
      const gateway = list.find(
        (e) => e.address === pool.gateway && e.prefix === pool.prefix && linkPath(topology, client, e),
      );
      if (!gateway) continue;
      try {
        const server = list.find(e => e.node.id === node.id && e.address && contains(pool, e.address) && linkPath(topology, client, e));
        if (!server && !relayReachable(topology, list, gateway, node)) continue;
      } catch {
        continue;
      }
      while (first <= last && used.has(numberToIpv4(first))) first++;
      if (first > last) continue;
      client.address = numberToIpv4(first);
      client.prefix = pool.prefix;
      client.gateway = pool.gateway;
      used.add(client.address);
      break;
    }
  }
  return list;
}


/** Model a Cisco IPv4 relay using its configured interface address as giaddr.
 * Dynamic routing, NAT, overlay and local firewall processing require other checks.
 */
function relayReachable(topology: Topology, list: Endpoint[], gateway: Endpoint, server: NetworkNode): boolean {
  const address = gateway.port.dhcpRelay;
  if (!address || gateway.tag || gateway.port.aclIn || gateway.port.vrf || gateway.node.data.vendor !== "cisco" || !routing(gateway.node.data)) return false;
  if (server.data.vendor !== "servers" || !server.data.services?.dhcp) return false;
  if (topology.nodes.some(({ data }) => data.nat || data.bgp || data.vrrp?.length || data.bundles?.length || data.firewall?.vpn.length || data.firewall?.sdwan || data.firewall?.policies.some(p => p.nat))) return false;
  const target = list.find(e => e.node.id === server.id && e.address === address);
  if (!target || target.node.id === gateway.node.id || routing(target.node.data)) return false;
  const probe: FlowProbe = { protocol: "udp", sourcePort: 67, destinationPort: 67 };
  const accepted = new Set<string>();
  const active = list.filter(e => e.address);
  return walk(topology, active, gateway, target, accepted, false, probe).reachable &&
    walk(topology, active, target, gateway, accepted, true, probe).reachable;
}

/** Logical IPv6 L2 and static routing for modeled hosts and Cisco routers. */
export function simulateIpv6(
  topology: Topology,
  sourceNodeId: string,
  sourcePortName: string,
  targetAddress: string,
): SimulationResult {
  const result = (status: SimulationResult["status"], message: string, path: string[] = []): SimulationResult =>
    ({ status, message, path, reachable: status === "reachable" });
  const sourceNode = topology.nodes.find(node => node.id === sourceNodeId);
  const sourcePort = sourceNode?.data.ports.find(port => port.name === sourcePortName);
  if (!sourceNode || !sourcePort?.enabled || !sourcePort.ipv6)
    return result("unknown", "Choisissez une interface IPv6 active.");
  try {
    const sourceEntry = ipv6Inventory(topology).find(entry => entry.nodeId === sourceNodeId && entry.port === sourcePortName);
    if (sourceEntry?.error) return result("unknown", sourceEntry.error);
    const source = parseIpv6Cidr(sourcePort.ipv6);
    const target = parseIpv6(targetAddress.trim());
    if (source.address === target) return result("reachable", "Adresse locale.", [sourceNodeId]);
    const matches = ipv6Inventory(topology).filter(entry => {
      if (!entry.enabled || entry.error) return false;
      return parseIpv6Cidr(entry.cidr).address === target;
    });
    if (matches.length !== 1)
      return result("unknown", matches.length ? "Adresse cible ambiguë." : "Adresse cible absente de la topologie.");
    const entry = matches[0];
    const targetNode = topology.nodes.find(node => node.id === entry.nodeId)!;
    const targetPort = targetNode.data.ports.find(port => port.name === entry.port)!;
    const targetCidr = parseIpv6Cidr(entry.cidr);
    const endpoint = (node: NetworkNode, port: Port): Endpoint => ({ node, port, tag: 0, address: "", prefix: 0 });
    const sourceEndpoint = endpoint(sourceNode, sourcePort), targetEndpoint = endpoint(targetNode, targetPort);
    if (ipv6Network(target, source.prefix) === source.network && ipv6Network(source.address, targetCidr.prefix) === targetCidr.network) {
      const path = linkPath(topology, sourceEndpoint, targetEndpoint);
      return path ? result("reachable", "Chemin de niveau 2 disponible selon la topologie.", path) : result("blocked", "Aucun chemin de niveau 2 actif entre ces interfaces.");
    }
    if (sourceNode.data.kind !== "pc" && sourceNode.data.vendor !== "cisco" || targetNode.data.kind !== "pc" && targetNode.data.vendor !== "cisco")
      return result("unknown", "Routage IPv6 : profil non pris en charge dans cette simulation.");
    const interfaces = topology.nodes.flatMap(node => node.data.ports.filter(port => port.enabled && port.ipv6 && port.mode === "routed")
      .map(port => ({ endpoint: endpoint(node, port), cidr: parseIpv6Cidr(port.ipv6!) })));
    const walkIpv6 = (start: Endpoint, finish: Endpoint): SimulationResult => {
      let current = start, path = [start.node.id];
      const destination = parseIpv6Cidr(finish.port.ipv6!).address;
      const seen = new Set<string>();
      while (current.node.id !== finish.node.id) {
        if (seen.has(current.node.id)) return result("blocked", "Boucle de routage IPv6.", path);
        seen.add(current.node.id);
        const own = interfaces.filter(item => item.endpoint.node.id === current.node.id);
        const candidates: { out: Endpoint; next: bigint; prefix: number; distance: number }[] = [];
        if (current.node.data.kind === "pc") {
          if (!current.port.ipv6Gateway) return result("unknown", "Passerelle IPv6 manquante sur le poste.", path);
          candidates.push({ out: current, next: parseIpv6(current.port.ipv6Gateway), prefix: 0, distance: 0 });
        } else if (current.node.data.kind === "router" && current.node.data.vendor === "cisco") {
          for (const item of own) if (ipv6Network(destination, item.cidr.prefix) === item.cidr.network)
            candidates.push({ out: item.endpoint, next: destination, prefix: item.cidr.prefix, distance: 0 });
          for (const route of current.node.data.ipv6Routes ?? []) {
            const network = parseIpv6Cidr(route.destination), next = parseIpv6(route.nextHop);
            if (ipv6Network(destination, network.prefix) !== network.network) continue;
            for (const item of own) if (ipv6Network(next, item.cidr.prefix) === item.cidr.network)
              candidates.push({ out: item.endpoint, next, prefix: network.prefix, distance: route.distance ?? 1 });
          }
        } else return result("unknown", "Routage ou filtrage IPv6 non pris en charge sur cet équipement.", path);
        candidates.sort((a,b) => b.prefix-a.prefix || a.distance-b.distance);
        let next: Endpoint | undefined;
        for (const candidate of candidates) {
          const local = parseIpv6Cidr(candidate.out.port.ipv6!);
          if (ipv6Network(candidate.next, local.prefix) !== local.network) continue;
          const peer = interfaces.find(item => item.cidr.address === candidate.next && item.endpoint.node.id !== current.node.id);
          if (!peer || ipv6Network(local.address, peer.cidr.prefix) !== peer.cidr.network) continue;
          const link = linkPath(topology, candidate.out, peer.endpoint);
          if (link) { next = peer.endpoint; path = [...path, ...link.slice(1)]; break; }
        }
        if (!next) return result("blocked", "Aucune route statique ou liaison IPv6 utilisable.", path);
        current = next;
      }
      return result("reachable", "Chemin IPv6 possible.", path);
    };
    if (interfaces.some(item => item.endpoint.node.data.ports.some(port => port.ipv6 && port.aclIn))) return result("unknown", "Filtrage IPv6 non simulé.");
    if (ipv6Inventory(topology).some(item => item.enabled && (item.error || item.duplicate))) return result("unknown", "Adresses IPv6 invalides ou dupliquées.");
    const outward = walkIpv6(sourceEndpoint, targetEndpoint);
    if (!outward.reachable) return outward;
    const back = walkIpv6(targetEndpoint, sourceEndpoint);
    if (!back.reachable) return { ...back, message: `Trajet retour : ${back.message}` };
    return result("reachable", "Aller-retour IPv6 statique possible selon le modèle.", outward.path);
  } catch (error) {
    return result("unknown", (error as Error).message);
  }
}
export function diagnose(topology: Topology): Diagnostic[] {
  const issues: Diagnostic[] = [];
  const error = (message: string) =>
    issues.push({ severity: "error", message });
  const warn = (message: string) =>
    issues.push({ severity: "warning", message });
  for (const entry of ipv6Inventory(topology)) {
    if (entry.error) error(`${entry.device} ${entry.port} : ${entry.error}`);
    if (entry.duplicate) error(`${entry.device} ${entry.port} : IPv6 déjà utilisée par ${entry.duplicate}.`);
  }
  const addresses = new Map<string, string>();
  const names = new Set<string>();
  for (const node of topology.nodes) {
    const d = node.data,
      name = d.hostname || node.id;
    if (!d.hostname.trim() || names.has(name.toLowerCase()))
      error(`${name} : nom vide ou dupliqué.`);
    names.add(name.toLowerCase());
    const recordAddress = (address: string, prefix: number, port: string) => {
      if (!address) return;
      try {
        validateHost(address, prefix);
        const canonical = numberToIpv4(ipv4ToNumber(address));
        if (addresses.has(canonical))
          error(
            `${name} : IPv4 ${canonical} déjà utilisée par ${addresses.get(canonical)}.`,
          );
        else addresses.set(canonical, `${name} ${port}`);
      } catch (e) {
        error(`${name} ${port} : ${(e as Error).message}`);
      }
    };
    for (const p of d.ports) {
      recordAddress(p.address, p.prefix, p.name);
      for (const sub of p.subinterfaces ?? [])
        recordAddress(sub.address, sub.prefix, `${p.name}.${sub.vlan}`);
      if (p.gateway)
        try {
          ipv4ToNumber(p.gateway);
          if (p.address && !contains(p, p.gateway))
            error(`${name} : passerelle hors du sous-réseau.`);
        } catch (e) {
          error((e as Error).message);
        }
    }
    if (d.management?.address) {
      try {
        validateHost(d.management.address, d.management.prefix);
        const address = numberToIpv4(ipv4ToNumber(d.management.address));
        if (addresses.has(address))
          error(
            `${name} : IPv4 de gestion ${address} déjà utilisée par ${addresses.get(address)}.`,
          );
        else addresses.set(address, `${name} gestion`);
        if (
          d.management.gateway &&
          !contains(d.management, d.management.gateway)
        )
          error(`${name} : passerelle de gestion hors du sous-réseau.`);
      } catch (e) {
        error(`${name} : ${(e as Error).message}`);
      }
    }
    for (const route of d.routes ?? [])
      try {
        validateNetwork(route.network, route.prefix);
        ipv4ToNumber(route.nextHop);
      } catch (e) {
        error(`${name} : ${(e as Error).message}`);
      }
    try {
      validateDhcp(d);
    } catch (e) {
      error(`${name} : ${(e as Error).message}`);
    }
  }
  for (const edge of topology.edges) {
    const a = topology.nodes.find((n) => n.id === edge.source),
      b = topology.nodes.find((n) => n.id === edge.target),
      p = a?.data.ports.find((p) => p.name === edge.sourceHandle),
      q = b?.data.ports.find((p) => p.name === edge.targetHandle);
    if (!a || !b || !p || !q) {
      error(`Lien ${edge.id} : port introuvable.`);
      continue;
    }
    if (!p.enabled || !q.enabled)
      warn(`${a.data.hostname} ↔ ${b.data.hostname} : interface désactivée.`);
    if (
      switching(a.data) &&
      switching(b.data) &&
      !unmanaged(a.data) &&
      !unmanaged(b.data) &&
      p.mode === "access" &&
      q.mode === "access" &&
      p.vlan !== q.vlan
    )
      warn(`${a.data.hostname} ↔ ${b.data.hostname} : VLAN access différents.`);
    if (
      p.mode === "trunk" &&
      q.mode === "trunk" &&
      !tags(p).some((vlan) => tags(q).includes(vlan))
    )
      error(
        `${a.data.hostname} ↔ ${b.data.hostname} : aucun VLAN trunk commun.`,
      );
  }
  return issues;
}
export type FlowProbe = { protocol: "icmp" } | { protocol: "tcp" | "udp"; sourcePort: number; destinationPort: number };
const pingProbe: FlowProbe = { protocol: "icmp" };

function serviceMatches(service: string, probe: FlowProbe): boolean {
  const name = service.toUpperCase();
  if (name === "ALL") return true;
  if (probe.protocol === "icmp") return name === "PING";
  const tcp: Record<string, number> = { HTTP: 80, HTTPS: 443, DNS: 53, SSH: 22, SMTP: 25, RDP: 3389 };
  const udp: Record<string, number> = { DNS: 53, NTP: 123, SNMP: 161, RADIUS: 1812 };
  return (probe.protocol === "tcp" ? tcp : udp)[name] === probe.destinationPort;
}

/** Only model a priority SD-WAN plan when every member has a declared default route. */
function supportedSdwan(device: Device, all: Endpoint[]): boolean {
  const plan = device.firewall?.sdwan;
  if (!plan) return true;
  if (plan.members.length < 2 || new Set(plan.members.map(m => m.interface)).size !== plan.members.length ||
      new Set(plan.members.map(m => m.priority)).size !== plan.members.length) return false;
  const defaults = (device.routes ?? []).filter(r => r.prefix === 0 && !r.vrf);
  return defaults.length === plan.members.length && plan.members.every(member => {
    const port = device.ports.find(p => p.name === member.interface && p.enabled && p.zone === "wan" && !p.vrf);
    try {
      return !!port?.address && port.address !== member.gateway && contains(port, member.gateway) &&
        all.filter(e => e.address === member.gateway).length === 1 &&
        defaults.filter(r => r.nextHop === member.gateway).length === 1;
    } catch { return false; }
  });
}

function aclAllows(endpoint: Endpoint, source: string, destination: string, probe: FlowProbe | { protocol: "esp" }) {
  if (!endpoint.port.aclIn) return true;
  const acl = endpoint.node.data.acls?.find(
    (acl) => acl.name === endpoint.port.aclIn,
  );
  const rule = acl?.rules.find(
    (rule) =>
      (rule.protocol === "ip" || rule.protocol === probe.protocol) &&
      (rule.destinationPort === undefined || "destinationPort" in probe && probe.destinationPort === rule.destinationPort) &&
      contains(rule.source, source) && contains(rule.destination, destination),
  );
  return rule?.action === "permit";
}

/** Require the modeled ingress ACL to allow IKE, NAT-T and ESP. */
function permitsIpsec(endpoint: Endpoint, source: string, destination: string) {
  const probes: (FlowProbe | { protocol: "esp" })[] = [
    { protocol: "udp", sourcePort: 500, destinationPort: 500 },
    { protocol: "udp", sourcePort: 4500, destinationPort: 4500 },
    { protocol: "esp" },
  ];
  return probes.every(probe => aclAllows(endpoint, source, destination, probe));
}

/** Limit BGP to reciprocal, directly connected Cisco eBGP sessions. */
function supportedBgp(topology: Topology, all: Endpoint[]) {
  const peers = topology.nodes.filter(node => node.data.bgp);
  if (peers.length > 12) return false;
  return peers.every(node => {
    const bgp = node.data.bgp!;
    if (node.data.vendor !== "cisco" || node.data.kind !== "router" || node.data.ospf || node.data.routes?.length || node.data.ports.some(port => port.vrf) || !Number.isInteger(bgp.asn) || bgp.asn < 1 || bgp.asn > 4294967295 || !bgp.neighbors.length || new Set(bgp.neighbors.map(n => n.address)).size !== bgp.neighbors.length) return false;
    for (const neighbor of bgp.neighbors) {
      const remotePort = all.find(e => e.address === neighbor.address && e.node.id !== node.id);
      const remote = remotePort?.node.data.bgp;
      if (!remotePort || !remote || remote.asn !== neighbor.asn || remote.asn === bgp.asn || remotePort.tag || remotePort.port.aclIn) return false;
      const localPort = all.find(e => e.node.id === node.id && remote.neighbors.some(n => n.address === e.address && n.asn === bgp.asn) && contains(e, remotePort.address) && contains(remotePort, e.address));
      if (!localPort || localPort.tag || localPort.port.aclIn) return false;
    }
    return bgp.networks.every(network => {
      validateNetwork(network.address, network.prefix);
      return all.some(e => e.node.id === node.id && !e.port.vrf && e.prefix === network.prefix && contains(network, e.address));
    });
  });
}

/** Propagate connected advertisements over reciprocal eBGP sessions. */
function bgpHop(topology: Topology, all: Endpoint[], own: Endpoint[], destination: string): Hop | undefined {
  const neighborEndpoint = (out: Endpoint, neighbor: string) => all.find(e => e.address === neighbor && e.node.id !== out.node.id && e.node.data.bgp?.neighbors.some(peer => peer.address === out.address && peer.asn === out.node.data.bgp?.asn) && contains(out, e.address) && contains(e, out.address) && linkPath(topology, out, e));
  const queue: { out: Endpoint; remote: Endpoint; first: Hop; asPath: number[] }[] = [];
  for (const out of own) for (const neighbor of out.node.data.bgp?.neighbors ?? []) {
    const remote = neighborEndpoint(out, neighbor.address);
    if (remote?.node.data.bgp) queue.push({ out, remote, first: { endpoint: out, next: remote }, asPath: [out.node.data.bgp!.asn] });
  }
  const candidates: { first: Hop; prefix: number; length: number }[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < queue.length; index++) {
    const { remote, first, asPath } = queue[index];
    const bgp = remote.node.data.bgp!;
    if (asPath.includes(bgp.asn)) continue;
    const key = JSON.stringify([remote.node.id, first.next.node.id, [...asPath].sort()]);
    if (seen.has(key)) continue;
    seen.add(key);
    for (const network of bgp.networks) if (contains(network, destination))
      candidates.push({ first, prefix: network.prefix, length: asPath.length });
    const local = all.filter(e => e.node.id === remote.node.id);
    for (const out of local) for (const neighbor of bgp.neighbors) {
      const next = neighborEndpoint(out, neighbor.address);
      if (next?.node.data.bgp && !asPath.includes(next.node.data.bgp.asn))
        queue.push({ out, remote: next, first, asPath: [...asPath, bgp.asn] });
    }
  }
  candidates.sort((a, b) => b.prefix - a.prefix || a.length - b.length);
  return candidates[0]?.first;
}

/** Model a single IPv4 VRRP group on a shared LAN with two Cisco routers. */
function supportedVrrp(all: Endpoint[], topology: Topology): boolean {
  const groups = new Map<string, Endpoint[]>();
  for (const node of topology.nodes) for (const group of node.data.vrrp ?? []) {
    const endpoint = all.find(e => e.node.id === node.id && e.port.name === group.interface && !e.tag);
    if (node.data.vendor !== "cisco" || node.data.kind !== "router" || !endpoint || endpoint.port.vrf ||
        !Number.isInteger(group.priority) || group.priority < 1 || group.priority > 254 ||
        !Number.isInteger(group.group) || group.group < 1 || group.group > 255 ||
        !contains(endpoint, group.virtualIp) || all.some(e => e.address === group.virtualIp)) return false;
    validateHost(group.virtualIp, endpoint.prefix);
    const key = JSON.stringify([group.group, group.virtualIp]);
    groups.set(key, [...(groups.get(key) ?? []), endpoint]);
  }
  return [...groups.values()].every(group => group.length === 2 && group[0].node.id !== group[1].node.id &&
    group[0].prefix === group[1].prefix && contains(group[0], group[1].address));
}

/** Check each modeled LACP member connects to a member of the same peer bundle. */
function supportedBundles(topology: Topology): boolean {
  for (const node of topology.nodes) for (const bundle of node.data.bundles ?? []) {
    if (node.data.vendor !== "cisco" || node.data.kind !== "switch" || bundle.ports.length < 2) return false;
    let peerBundle: string | undefined;
    let portProfile: string | undefined;
    for (const name of bundle.ports) {
      const port = node.data.ports.find(p => p.name === name);
      if (!port?.enabled || port.mode === "routed") return false;
      const profile = JSON.stringify([port.mode, port.vlan, port.allowedVlans, port.nativeVlan ?? 1]);
      if (portProfile && portProfile !== profile) return false;
      portProfile = profile;
      const edges = topology.edges.filter(edge => (edge.source === node.id && edge.sourceHandle === name) ||
        (edge.target === node.id && edge.targetHandle === name));
      // A disconnected member is a failed link in the failure scenario.
      if (!edges.length) continue;
      if (edges.length !== 1) return false;
      const edge = edges[0], forward = edge.source === node.id;
      const peer = topology.nodes.find(n => n.id === (forward ? edge.target : edge.source));
      const peerPort = forward ? edge.targetHandle : edge.sourceHandle;
      const other = peer?.data.bundles?.find(b => b.ports.includes(peerPort ?? ""));
      if (!peer || peer.data.vendor !== "cisco" || peer.data.kind !== "switch" || !other) return false;
      const identity = JSON.stringify([peer.id, other.id]);
      if (peerBundle && peerBundle !== identity) return false;
      peerBundle = identity;
    }
  }
  return true;
}
function walk(
  topology: Topology,
  all: Endpoint[],
  start: Endpoint,
  target: Endpoint,
  acceptedFlows: Set<string> = new Set(),
  reply = false,
  probe: FlowProbe = pingProbe,
  translations: Translation[] = [],
): SimulationResult {
  let current = start,
    path = [start.node.id];
  let sourceAddress = start.address;
  const translation = reply ? translations[0] : undefined;
  if (translation) target = translation.outside;
  const decisions: NonNullable<SimulationResult["decisions"]> = [];
  const visited = new Set<string>();
  const failure = (
    message: string,
    status: "blocked" | "unknown" = "blocked",
  ): SimulationResult => ({
    reachable: false,
    path,
    message,
    status,
    decisions,
  });
  const peer = (out: Endpoint, address: string) => {
    const direct = all.find(
      (e) =>
        e.address === address &&
        e.node.id !== out.node.id &&
        contains(out, address) &&
        linkPath(topology, out, e),
    );
    if (direct) return direct;
    return all.filter(e => e.node.id !== out.node.id && e.node.data.vrrp?.some(group =>
      group.interface === e.port.name && group.virtualIp === address) && contains(out, address) && linkPath(topology, out, e))
      .sort((a, b) => {
        const priority = (e: Endpoint) => e.node.data.vrrp!.find(group => group.interface === e.port.name && group.virtualIp === address)!.priority;
        return priority(b) - priority(a) || ipv4ToNumber(b.address) - ipv4ToNumber(a.address);
      })[0];
  };
  while (true) {
    if (reply && translation && target === translation.outside && current.node.id === translation.outside.node.id) {
      if (endpointKey(current) !== endpointKey(translation.outside)) return failure("Retour NAT sur une interface inattendue.", "unknown");
      target = translation.original;
      decisions.push({ device: current.node.data.hostname, method: "NAT return", nextHop: target.address });
    }
    if (
      current.node.id === target.node.id &&
      (current.address === target.address || routing(current.node.data) && (current.port.vrf ?? "") === (target.port.vrf ?? ""))
    )
      return {
        reachable: true,
        path,
        message: "Destination atteinte.",
        status: "reachable",
        decisions,
      };
    const key = endpointKey(current);
    if (visited.has(key)) return failure("Boucle de routage détectée.");
    visited.add(key);
    let hop: Hop | undefined;
    let method = "connected";
    if (!routing(current.node.data)) {
      const nextAddress = contains(current, target.address)
        ? target.address
        : current.gateway;
      if (!nextAddress)
        return failure(`${current.node.data.hostname} : passerelle manquante.`);
      const next = peer(current, nextAddress);
      if (next) hop = { endpoint: current, next };
      if (nextAddress === current.gateway) method = "gateway";
    } else {
      const domain = current.port.vrf ?? "";
      const own = all.filter((e) => e.node.id === current.node.id && e.address && (e.port.vrf ?? "") === domain);
      const directly = own
        .filter((e) => contains(e, target.address))
        .sort((a, b) => b.prefix - a.prefix);
      const routes = (current.node.data.routes ?? [])
        .filter((r) =>
          (r.vrf ?? "") === domain && contains({ address: r.network, prefix: r.prefix }, target.address),
        )
        .sort((a, b) => b.prefix - a.prefix || (a.distance ?? (current.node.data.vendor === "fortinet" ? 10 : 1)) - (b.distance ?? (current.node.data.vendor === "fortinet" ? 10 : 1)));
      const route = routes[0];
      const tunnels = (current.node.data.firewall?.vpn ?? []).filter(v =>
        contains({ address: v.remoteNetwork, prefix: v.remotePrefix }, target.address) &&
        contains({ address: v.localNetwork, prefix: v.localPrefix }, sourceAddress));
      const protectedDestinations = (current.node.data.firewall?.vpn ?? []).filter(v =>
        contains({ address: v.remoteNetwork, prefix: v.remotePrefix }, target.address));
      if (!tunnels.length && protectedDestinations.length && protectedDestinations.some(v => v.traffic?.blackhole))
        return failure("Source hors du sélecteur VPN, route de rejet active.");
      if (!tunnels.length && protectedDestinations.length)
        return failure("Source hors du sélecteur VPN. Une autre route peut être utilisée.", "unknown");
      const tunnel = tunnels.sort((a, b) => b.remotePrefix - a.remotePrefix)[0];
      if (tunnel && ((current.port.vrf ?? "") || tunnels.filter(v => v.remotePrefix === tunnel.remotePrefix).length > 1))
        return failure("VPN en VRF ou sélecteurs ambigus hors profil.", "unknown");
      if (tunnel && (!directly.length || directly[0].prefix < tunnel.remotePrefix) &&
          (!route || route.prefix <= tunnel.remotePrefix)) {
        if (!tunnel.traffic) return failure("Profil de trafic VPN non déclaré.", "unknown");
        if (!tunnel.traffic.route)
          return failure(tunnel.traffic.blackhole ? "Route VPN absente, route de rejet active." : "Route VPN absente. Une fuite par une autre route reste possible.", tunnel.traffic.blackhole ? "blocked" : "unknown");
        const wan = current.node.data.ports.find(p => p.enabled && p.name === tunnel.interface);
        const peers = topology.nodes.flatMap(node => {
          if (node.id === current.node.id) return [];
          return (node.data.firewall?.vpn ?? []).flatMap(remote => {
            const port = node.data.ports.find(p => p.enabled && p.name === remote.interface);
            return wan && port && wan.address === remote.remoteGateway && port.address === tunnel.remoteGateway &&
              remote.localNetwork === tunnel.remoteNetwork && remote.localPrefix === tunnel.remotePrefix &&
              remote.remoteNetwork === tunnel.localNetwork && remote.remotePrefix === tunnel.localPrefix
              ? [{ node, remote, port }] : [];
          });
        });
        if (peers.length !== 1) return failure("Pair VPN réciproque absent ou ambigu.", "unknown");
        const remote = peers[0];
        if (!remote.remote.traffic) return failure("Profil de trafic du pair VPN non déclaré.", "unknown");
        if (!hasRoutedVpnUnderlay(topology, current.node.id, tunnel.interface, remote.node.id, remote.remote.interface))
          return failure(tunnel.traffic.blackhole ? "Sous-réseau direct VPN indisponible, route de rejet active." : "Sous-réseau direct VPN indisponible. Une autre route peut être utilisée.", tunnel.traffic.blackhole ? "blocked" : "unknown");
        const virtual = (node: NetworkNode, port: Port, name: string, address: string): Endpoint => ({
          node, port: { ...port, name, aclIn: undefined, natRole: undefined }, tag: 0, address, prefix: 32,
        });
        hop = {
          endpoint: virtual(current.node, wan!, tunnel.name, tunnel.remoteGateway),
          next: virtual(remote.node, remote.port, remote.remote.name, wan!.address),
          tunnel: true,
        };
        method = "IPsec (profil logique)";
      }
      const useConnected =
        !hop && directly.length > 0 && (!route || directly[0].prefix >= route.prefix);
      for (const out of useConnected
        ? directly.filter((e) => e.prefix === directly[0].prefix)
        : []) {
        const next = peer(out, target.address);
        if (next) {
          hop = { endpoint: out, next };
          break;
        }
      }
      if (!hop && useConnected)
        return failure(
          `${current.node.data.hostname} : destination inaccessible sur le réseau connecté.`,
        );
      if (!hop) {
        if (route) {
          method = "static";
          const members = current.node.data.firewall?.sdwan?.members;
          const candidates = routes.filter(item => item.prefix === route.prefix);
          if (route.prefix === 0 && members) candidates.sort((a, b) =>
            (members.find(m => m.gateway === a.nextHop)?.priority ?? 256) -
            (members.find(m => m.gateway === b.nextHop)?.priority ?? 256));
          for (const candidate of candidates) {
            for (const out of own) {
              const next = peer(out, candidate.nextHop);
              if (next && (route.prefix !== 0 || !members || members.some(m => m.gateway === candidate.nextHop && m.interface === out.port.name))) {
                hop = { endpoint: out, next };
                if (route.prefix === 0 && members) method = "SD-WAN (priorité, lien direct)";
                break;
              }
            }
            if (hop) break;
          }
          if (!hop)
            return failure(
              `${current.node.data.hostname} : prochain saut statique inaccessible.`,
            );
        }
      }
      if (!hop && !domain && current.node.data.bgp) {
        hop = bgpHop(topology, all, own, target.address);
        if (hop) method = "eBGP";
      }
      if (!hop && !domain && current.node.data.ospf) {
        method = "OSPF";
        // Logical OSPF paths use matching adjacencies. Inter-area transit is restricted to area 0.
        type Phase = "origin" | "backbone" | "destination";
        type OspfStep = { out: Endpoint; first?: Hop; phase: Phase };
        const queue: OspfStep[] = own.filter(e => e.port.ospfArea !== undefined)
          .map(out => ({ out, phase: out.port.ospfArea === 0 ? "backbone" : "origin" }));
        const seen = new Set<string>();
        for (let i = 0; i < queue.length && !hop; i++) {
          const { out, first, phase } = queue[i];
          const key = `${endpointKey(out)}:${phase}`;
          if (seen.has(key)) continue;
          seen.add(key);
          for (const remote of all.filter(e => e.node.id !== out.node.id && e.node.id !== current.node.id &&
            e.node.data.ospf && e.port.ospfArea === out.port.ospfArea && e.address &&
            contains(out, e.address) && contains(e, out.address) && e.prefix === out.prefix)) {
            if (!linkPath(topology, out, remote)) continue;
            const firstHop = first ?? { endpoint: out, next: remote };
            const interfaces = all.filter(e => e.node.id === remote.node.id && e.address && e.port.ospfArea !== undefined);
            const backbone = interfaces.some(e => e.port.ospfArea === 0);
            for (const endpoint of interfaces) {
              const area = endpoint.port.ospfArea!;
              let nextPhase: Phase = phase;
              if (area !== out.port.ospfArea) {
                if (!backbone || phase === "destination") continue;
                if (area === 0) nextPhase = "backbone";
                else if (out.port.ospfArea === 0 || phase === "origin") nextPhase = "destination";
                else continue;
              }
              if (contains(endpoint, target.address)) { hop = firstHop; break; }
              queue.push({ out: endpoint, first: firstHop, phase: nextPhase });
            }
            if (hop) break;
          }
        }
      }
    }
    if (!hop)
      return failure(
        `${current.node.data.hostname} : aucune route ou liaison utilisable.`,
      );
    decisions.push({ device: current.node.data.hostname, method, nextHop: hop.next.address });
    if (
      current.node.data.kind === "firewall" &&
      current.node.id !== start.node.id
    ) {
      const firewall = current.node.data.firewall;
      if (!firewall)
        return failure(
          `${current.node.data.hostname} : aucune politique de filtrage définie.`,
        );
      const key = JSON.stringify([
        current.node.id,
        current.port.name,
        hop.endpoint.port.name,
      ]);
      const reverseKey = JSON.stringify([
        current.node.id,
        hop.endpoint.port.name,
        current.port.name,
      ]);
      if (!(reply && acceptedFlows.has(reverseKey))) {
        const inbound = firewall.vpn.find(v => v.name === current.port.name);
        const outbound = firewall.vpn.find(v => v.name === hop!.endpoint.port.name);
        if (inbound || outbound) {
          const vpn = inbound ?? outbound!;
          const traffic = vpn.traffic;
          if (!traffic) return failure("Profil de trafic VPN non déclaré.", "unknown");
          if (!(inbound ? traffic.inbound : traffic.outbound) || !traffic.services.some(s => serviceMatches(s, probe)))
            return failure(`${current.node.data.hostname} : trafic refusé par le profil VPN.`);
          if (!reply) acceptedFlows.add(key);
        } else {
        const matches = (name: string, address: string) =>
          name.toLowerCase() === "all" ||
          firewall.objects.some(
            (object) => object.name === name && contains(object, address),
          );
        const rule = firewall.policies.find(
          (p) =>
            p.from === current.port.name &&
            p.to === hop!.endpoint.port.name &&
            matches(p.source, sourceAddress) &&
            matches(p.destination, target.address) &&
            p.services.some((service) =>
              serviceMatches(service, probe),
            ),
        );
        if (!rule || rule.action !== "accept")
          return failure(
            `${current.node.data.hostname} : ${probe.protocol.toUpperCase()} refusé par la politique de sécurité.`,
          );
        if (rule.nat) {
          if (reply || translations.length || hop.endpoint.tag || !hop.endpoint.address)
            return failure(`${current.node.data.hostname} : traduction NAT hors profil source simple.`, "unknown");
          translations.push({ outside: hop.endpoint, original: start });
          sourceAddress = hop.endpoint.address;
          decisions.push({ device: current.node.data.hostname, method: "SNAT", nextHop: sourceAddress });
        }
        if (!reply) acceptedFlows.add(key);
        }
      }
    }
    const nat = current.node.data.nat;
    if (nat && current.port.natRole === "inside" && hop.endpoint.port.natRole === "outside" && contains({ address: nat.network, prefix: nat.prefix }, sourceAddress)) {
      if (reply || translations.length || hop.endpoint.tag || current.tag || hop.endpoint.port.name !== nat.outside)
        return failure(`${current.node.data.hostname} : traduction NAT hors profil source simple.`, "unknown");
      translations.push({ outside: hop.endpoint, original: start });
      sourceAddress = hop.endpoint.address;
      decisions.push({ device: current.node.data.hostname, method: "SNAT", nextHop: sourceAddress });
    }
    const link = hop.tunnel ? [hop.endpoint.node.id, hop.next.node.id] : linkPath(topology, hop.endpoint, hop.next);
    if (!link) return failure("Liaison de niveau 2 introuvable.");
    path = [...path, ...link.slice(1)];
    if (
      hop.next.node.data.kind === "firewall" &&
      hop.next.node.id === target.node.id && !(reply && translation && target === translation.outside)
    )
      return failure(
        `${hop.next.node.data.hostname} : accès local au pare-feu non simulé.`,
        "unknown",
      );
    if (!aclAllows(hop.next, sourceAddress, target.address, probe))
      return failure(
        `${hop.next.node.data.hostname} : paquet ${probe.protocol.toUpperCase()} bloqué par une ACL.`,
      );
    current = hop.next;
  }
}
/** Limit checks to the connected design component. Logical site links are
 * included for uncertainty checks only. They are never used as packet paths. */
function flowComponent(topology: Topology, sourceId: string, targetId: string): Topology {
  const ids = new Set([sourceId, targetId]);
  const links = [...topology.edges, ...(topology.siteLinks ?? [])];
  let changed = true;
  while (changed) {
    changed = false;
    for (const link of links) {
      if (!ids.has(link.source) && !ids.has(link.target)) continue;
      for (const id of [link.source, link.target]) {
        if (!ids.has(id)) { ids.add(id); changed = true; }
      }
    }
  }
  return {
    ...topology,
    nodes: topology.nodes.filter(node => ids.has(node.id)),
    edges: topology.edges.filter(edge => ids.has(edge.source) && ids.has(edge.target)),
    siteLinks: topology.siteLinks?.filter(link => ids.has(link.source) && ids.has(link.target)),
  };
}

export function simulateFlow(
  topology: Topology,
  sourceId: string,
  targetId: string,
  probe: FlowProbe,
): SimulationResult {
  try {
    topology = flowComponent(topology, sourceId, targetId);
    if (probe.protocol !== "icmp" && [probe.sourcePort, probe.destinationPort].some(port => !Number.isInteger(port) || port < 1 || port > 65535)) throw new Error("Ports TCP/UDP invalides.");
    const invalid = diagnose(topology).find(
      (issue) => issue.severity === "error",
    );
    if (invalid)
      return {
        reachable: false,
        path: [],
        message: invalid.message,
        status: "unknown",
      };
    const all = resolveEndpoints(topology).filter((e) => e.address);
    const source = all.find((e) => e.node.id === sourceId),
      target = all.find((e) => e.node.id === targetId);
    if (!source || !target || sourceId === targetId)
      return {
        reachable: false,
        status: "unknown",
        path: [],
        message:
          "Sélectionnez deux équipements distincts avec une IPv4 active (statique ou DHCP).",
      };
    const unsupported = topology.nodes.flatMap(({ data }) => [
      ...(probe.protocol !== "icmp" && data.firewall?.vips.length ? [`${data.hostname} (VIP)`] : []),
      ...(data.nat && (data.vendor !== "cisco" || data.ports.some(port => port.vrf)) ? [`${data.hostname} (NAT hors profil)`] : []),
      ...(!supportedSdwan(data, all) ? [`${data.hostname} (SD-WAN hors profil de routes et passerelles directes)`] : []),
    ]);
    if (!supportedBgp(topology, all)) unsupported.push("BGP (hors profil eBGP direct)");
    if (!supportedVrrp(all, topology)) unsupported.push("VRRP (hors profil à deux routeurs)");
    if (!supportedBundles(topology)) unsupported.push("LACP (hors profil Cisco entre deux switches)");
    const ospfAreas = new Set(
      topology.nodes.flatMap(({ data }) =>
        data.ospf
          ? data.ports.flatMap((port) =>
              port.ospfArea === undefined ? [] : [port.ospfArea],
            )
          : [],
      ),
    );
    if (ospfAreas.size > 1 && !ospfAreas.has(0)) unsupported.push("OSPF multi-aire sans backbone 0");
    if (unsupported.length)
      return {
        reachable: false,
        status: "unknown",
        path: [],
        message: `Technologies non prises en charge par cette simulation : ${unsupported.join(", ")}.`,
      };
    const acceptedFlows = new Set<string>();
    const translations: Translation[] = [];
    const outward = walk(topology, all, source, target, acceptedFlows, false, probe, translations);
    if (!outward.reachable) return outward;
    const replyProbe: FlowProbe = probe.protocol === "icmp" ? probe : { protocol: probe.protocol, sourcePort: probe.destinationPort, destinationPort: probe.sourcePort };
    const back = walk(topology, all, target, source, acceptedFlows, true, replyProbe, translations);
    if (!back.reachable)
      return { ...back, message: `Trajet retour : ${back.message}` };
    return {
      ...outward,
      status: "reachable",
      returnPath: back.path,
      message: `${probe.protocol.toUpperCase()} ${source.address} → ${target.address}${probe.protocol === "icmp" ? "" : `:${probe.destinationPort}`} : aller-retour logique possible.`,
    };
  } catch (e) {
    return {
      reachable: false,
      status: "unknown",
      path: [],
      message: `Configuration invalide : ${(e as Error).message}`,
    };
  }
}

export function simulatePing(topology: Topology, sourceId: string, targetId: string): SimulationResult {
  return simulateFlow(topology, sourceId, targetId, pingProbe);
}

/** Evaluate the converged topology after removing physical links together. */
export function simulateLinkFailures(
  topology: Topology, sourceId: string, targetId: string, edgeIds: string[], probe: FlowProbe = pingProbe,
) {
  const failed = new Set(edgeIds);
  if (!failed.size || failed.size !== edgeIds.length || failed.size > 8)
    throw new Error("Choisissez de 1 a 8 liaisons distinctes.");
  if ([...failed].some(id => !topology.edges.some(edge => edge.id === id)))
    throw new Error("Liaison introuvable.");
  return {
    before: simulateFlow(topology, sourceId, targetId, probe),
    after: simulateFlow({ ...topology, edges: topology.edges.filter(edge => !failed.has(edge.id)) }, sourceId, targetId, probe),
  };
}
export function simulateLinkFailure(
  topology: Topology, sourceId: string, targetId: string, edgeId: string, probe: FlowProbe = pingProbe,
) {
  return simulateLinkFailures(topology, sourceId, targetId, [edgeId], probe);
}
export function listDhcpLeases(topology: Topology) {
  return resolveEndpoints(topology)
    .filter((e) => e.dhcp)
    .map((e) => ({
      hostname: e.node.data.hostname,
      address: e.address,
      prefix: e.prefix,
      gateway: e.gateway ?? "",
    }));
}
export function poolForNetwork(
  name: string,
  address: string,
  prefix: number,
): DhcpPool {
  validateNetwork(address, prefix);
  if (prefix > 30) throw new Error("Choisissez un réseau /30 ou plus grand.");
  const value = ipv4ToNumber(address);
  return {
    name,
    address,
    prefix,
    gateway: numberToIpv4(value + 1),
    first: numberToIpv4(value + 2),
    last: numberToIpv4(value + 2 ** (32 - prefix) - 2),
    dns: "",
  };
}
