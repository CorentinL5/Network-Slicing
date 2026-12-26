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
}
export interface SimulationResult {
  reachable: boolean;
  path: string[];
  message: string;
  status: "reachable" | "blocked" | "unknown";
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
      const server = list.find(
        (e) =>
          e.node.id === node.id &&
          e.address &&
          contains(pool, e.address) &&
          linkPath(topology, client, e),
      );
      const gateway = list.find(
        (e) => e.address === pool.gateway && linkPath(topology, client, e),
      );
      if (!server || !gateway) continue;
      let first: number, last: number;
      try {
        validateDhcp(node.data);
        first = ipv4ToNumber(pool.first);
        last = ipv4ToNumber(pool.last);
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
  const udp: Record<string, number> = { DNS: 53, NTP: 123 };
  return (probe.protocol === "tcp" ? tcp : udp)[name] === probe.destinationPort;
}

function aclAllows(endpoint: Endpoint, source: string, destination: string, probe: FlowProbe) {
  if (!endpoint.port.aclIn) return true;
  const acl = endpoint.node.data.acls?.find(
    (acl) => acl.name === endpoint.port.aclIn,
  );
  const rule = acl?.rules.find(
    (rule) =>
      (rule.protocol === "ip" || rule.protocol === probe.protocol) &&
      (rule.destinationPort === undefined || probe.protocol !== "icmp" && probe.destinationPort === rule.destinationPort) &&
      contains(rule.source, source) && contains(rule.destination, destination),
  );
  return rule?.action === "permit";
}
function walk(
  topology: Topology,
  all: Endpoint[],
  start: Endpoint,
  target: Endpoint,
  acceptedFlows: Set<string> = new Set(),
  reply = false,
  probe: FlowProbe = pingProbe,
): SimulationResult {
  let current = start,
    path = [start.node.id];
  const visited = new Set<string>();
  const failure = (
    message: string,
    status: "blocked" | "unknown" = "blocked",
  ): SimulationResult => ({
    reachable: false,
    path,
    message,
    status,
  });
  const peer = (out: Endpoint, address: string) =>
    all.find(
      (e) =>
        e.address === address &&
        e.node.id !== out.node.id &&
        contains(out, address) &&
        linkPath(topology, out, e),
    );
  while (true) {
    if (
      current.node.id === target.node.id &&
      (current.address === target.address || routing(current.node.data))
    )
      return {
        reachable: true,
        path,
        message: "Destination atteinte.",
        status: "reachable",
      };
    const key = endpointKey(current);
    if (visited.has(key)) return failure("Boucle de routage détectée.");
    visited.add(key);
    let hop: Hop | undefined;
    if (!routing(current.node.data)) {
      const nextAddress = contains(current, target.address)
        ? target.address
        : current.gateway;
      if (!nextAddress)
        return failure(`${current.node.data.hostname} : passerelle manquante.`);
      const next = peer(current, nextAddress);
      if (next) hop = { endpoint: current, next };
    } else {
      const own = all.filter((e) => e.node.id === current.node.id && e.address);
      const directly = own
        .filter((e) => contains(e, target.address))
        .sort((a, b) => b.prefix - a.prefix);
      const routes = (current.node.data.routes ?? [])
        .filter((r) =>
          contains({ address: r.network, prefix: r.prefix }, target.address),
        )
        .sort((a, b) => b.prefix - a.prefix || (a.distance ?? (current.node.data.vendor === "fortinet" ? 10 : 1)) - (b.distance ?? (current.node.data.vendor === "fortinet" ? 10 : 1)));
      const route = routes[0];
      const useConnected =
        directly.length > 0 && (!route || directly[0].prefix >= route.prefix);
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
          for (const candidate of routes.filter(item => item.prefix === route.prefix)) {
            for (const out of own) {
              const next = peer(out, candidate.nextHop);
              if (next) { hop = { endpoint: out, next }; break; }
            }
            if (hop) break;
          }
          if (!hop)
            return failure(
              `${current.node.data.hostname} : prochain saut statique inaccessible.`,
            );
        }
      }
      if (!hop && current.node.data.ospf) {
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
        const matches = (name: string, address: string) =>
          name.toLowerCase() === "all" ||
          firewall.objects.some(
            (object) => object.name === name && contains(object, address),
          );
        const rule = firewall.policies.find(
          (p) =>
            p.from === current.port.name &&
            p.to === hop!.endpoint.port.name &&
            matches(p.source, start.address) &&
            matches(p.destination, target.address) &&
            p.services.some((service) =>
              serviceMatches(service, probe),
            ),
        );
        if (!rule || rule.action !== "accept")
          return failure(
            `${current.node.data.hostname} : ${probe.protocol.toUpperCase()} refusé par la politique de sécurité.`,
          );
        if (rule.nat)
          return failure(
            `${current.node.data.hostname} : NAT de cette règle non simulé.`,
            "unknown",
          );
        if (!reply) acceptedFlows.add(key);
      }
    }
    const link = linkPath(topology, hop.endpoint, hop.next);
    if (!link) return failure("Liaison de niveau 2 introuvable.");
    path = [...path, ...link.slice(1)];
    if (
      hop.next.node.data.kind === "firewall" &&
      hop.next.node.id === target.node.id
    )
      return failure(
        `${hop.next.node.data.hostname} : accès local au pare-feu non simulé.`,
        "unknown",
      );
    if (!aclAllows(hop.next, start.address, target.address, probe))
      return failure(
        `${hop.next.node.data.hostname} : paquet ${probe.protocol.toUpperCase()} bloqué par une ACL.`,
      );
    current = hop.next;
  }
}
export function simulateFlow(
  topology: Topology,
  sourceId: string,
  targetId: string,
  probe: FlowProbe,
): SimulationResult {
  try {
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
      ...(data.nat ? [`${data.hostname} (NAT Cisco)`] : []),
      ...(data.bgp ? [`${data.hostname} (BGP)`] : []),
      ...(data.vrrp?.length ? [`${data.hostname} (VRRP)`] : []),
      ...(data.firewall?.vpn.length ? [`${data.hostname} (VPN)`] : []),
      ...(data.bundles?.length ? [`${data.hostname} (LACP)`] : []),
    ]);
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
    const outward = walk(topology, all, source, target, acceptedFlows, false, probe);
    if (!outward.reachable) return outward;
    const replyProbe: FlowProbe = probe.protocol === "icmp" ? probe : { protocol: probe.protocol, sourcePort: probe.destinationPort, destinationPort: probe.sourcePort };
    const back = walk(topology, all, target, source, acceptedFlows, true, replyProbe);
    if (!back.reachable)
      return { ...back, message: `Trajet retour : ${back.message}` };
    return {
      ...outward,
      status: "reachable",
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

export function simulateLinkFailure(
  topology: Topology,
  sourceId: string,
  targetId: string,
  edgeId: string,
  probe: FlowProbe = pingProbe,
) {
  if (!topology.edges.some((edge) => edge.id === edgeId))
    throw new Error("Liaison introuvable.");
  return {
    before: simulateFlow(topology, sourceId, targetId, probe),
    after: simulateFlow(
      {
        ...topology,
        edges: topology.edges.filter((edge) => edge.id !== edgeId),
      },
      sourceId,
      targetId,
      probe,
    ),
  };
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
