import { siteFor } from "./audit.ts";
import { ipv4ToNumber, numberToIpv4, type Device } from "./model.ts";
import type { Topology } from "./projects.ts";
import { contains, networkOf, validIdentifier, validateHost } from "./validation.ts";
import { hasDirectIpv4Adjacency } from "./simulation.ts";

export interface FortigateVpnPairPlan {
  name: string;
  source: string;
  target: string;
  sourceWan: string;
  targetWan: string;
  sourceLan: string;
  targetLan: string;
}

/** Prepare reciprocal IPsec selectors without storing secrets or modifying either input. */
export function createFortigateVpnPair(topology: Topology, plan: FortigateVpnPairPlan, linkId: string): Topology {
  if (!validIdentifier(plan.name) || plan.name.length > 15) throw new Error("Nom de tunnel invalide (15 caractères maximum).");
  const source = topology.nodes.find(node => node.id === plan.source);
  const target = topology.nodes.find(node => node.id === plan.target);
  if (!source || !target || source.id === target.id || [source, target].some(node => node.data.vendor !== "fortinet" || node.data.kind !== "firewall"))
    throw new Error("Sélectionnez deux FortiGate distincts.");
  if (siteFor(topology, source.data).id === siteFor(topology, target.data).id)
    throw new Error("Les passerelles doivent appartenir à deux sites distincts.");
  const links = topology.siteLinks ?? [];
  const existing = links.find(link => (link.source === source.id && link.target === target.id) || (link.source === target.id && link.target === source.id));
  if (existing && existing.transport !== "vpn") throw new Error("Une liaison d'un autre type relie déjà ces passerelles.");
  if (!existing && (!linkId || links.some(link => link.id === linkId))) throw new Error("Identifiant de liaison invalide.");

  function interfaces(device: Device, wanName: string, lanName: string) {
    const wan = device.ports.find(port => port.name === wanName && port.enabled && port.zone === "wan" && port.address);
    const lan = device.ports.find(port => port.name === lanName && port.enabled && ["lan", "dmz"].includes(port.zone ?? "") && port.address);
    if (!wan || !lan || wan === lan) throw new Error("Sélectionnez une interface WAN et un réseau LAN ou DMZ actifs et adressés.");
    validateHost(wan.address, wan.prefix);
    validateHost(lan.address, lan.prefix);
    const firstOctet = Math.floor(ipv4ToNumber(wan.address) / 2 ** 24);
    if (firstOctet === 0 || firstOctet === 127 || firstOctet >= 224 || numberToIpv4(ipv4ToNumber(wan.address)) !== wan.address)
      throw new Error("Adresse WAN IPv4 invalide pour un pair IPsec.");
    return { wan, lan, network: { address: numberToIpv4(networkOf(lan.address, lan.prefix)), prefix: lan.prefix } };
  }
  const a = interfaces(source.data, plan.sourceWan, plan.sourceLan);
  const b = interfaces(target.data, plan.targetWan, plan.targetLan);
  if (a.wan.address === b.wan.address || !a.network.prefix || !b.network.prefix ||
      contains(a.network, b.network.address) || contains(b.network, a.network.address) ||
      contains(a.network, b.wan.address) || contains(b.network, a.wan.address) ||
      contains(a.network, a.wan.address) || contains(b.network, b.wan.address))
    throw new Error("Les réseaux protégés et les adresses WAN doivent être distincts.");
  function addTunnel(device: Device, wan: string, gateway: string, local: { address: string; prefix: number }, remote: { address: string; prefix: number }): Device {
    const firewall = device.firewall ?? { objects: [], policies: [], vips: [], vpn: [], relays: [] };
    if (device.ports.some(port => port.name.toLowerCase() === plan.name.toLowerCase()))
      throw new Error(`${device.hostname} : le nom du tunnel correspond à une interface physique.`);
    if (firewall.vpn.some(vpn => vpn.name.toLowerCase() === plan.name.toLowerCase() ||
      contains({ address: vpn.remoteNetwork, prefix: vpn.remotePrefix }, remote.address) || contains(remote, vpn.remoteNetwork)))
      throw new Error(`${device.hostname} : nom ou réseau distant déjà utilisé par un VPN.`);
    if (device.ports.some(port => port.enabled && port.address &&
      (contains(port, remote.address) || contains(remote, port.address))))
      throw new Error(`${device.hostname} : le réseau distant chevauche un réseau connecté.`);
    return { ...device, firewall: { ...firewall, vpn: [...firewall.vpn, {
      name: plan.name, interface: wan, remoteGateway: gateway,
      localNetwork: local.address, localPrefix: local.prefix, remoteNetwork: remote.address, remotePrefix: remote.prefix,
    }] } };
  }
  const updatedSource = addTunnel(source.data, a.wan.name, b.wan.address, a.network, b.network);
  const updatedTarget = addTunnel(target.data, b.wan.name, a.wan.address, b.network, a.network);
  return {
    ...topology,
    nodes: topology.nodes.map(node => node.id === source.id ? { ...node, data: updatedSource } : node.id === target.id ? { ...node, data: updatedTarget } : node),
    siteLinks: existing ? links : [...links, { id: linkId, source: source.id, target: target.id, transport: "vpn" }],
  };
}

/** Review the proposed selectors and direct underlay without assuming an established tunnel. */
export function previewFortigateVpnPair(topology: Topology, plan: FortigateVpnPairPlan) {
  let linkId = "preview-vpn";
  while (topology.siteLinks?.some(link => link.id === linkId)) linkId += "-x";
  const updated = createFortigateVpnPair(topology, plan, linkId);
  const source = updated.nodes.find(node => node.id === plan.source)!.data;
  const target = updated.nodes.find(node => node.id === plan.target)!.data;
  const left = source.firewall!.vpn.at(-1)!;
  const right = target.firewall!.vpn.at(-1)!;
  return {
    source: { hostname: source.hostname, ...left },
    target: { hostname: target.hostname, ...right },
    directUnderlay: hasDirectIpv4Adjacency(topology, plan.source, plan.sourceWan, plan.target, plan.targetWan),
  };
}

/** Conditional tunnel design checks, without assuming IKE negotiation or tunnel policies. */
export function checkVpnUnderlay(topology: Topology, failedEdge?: string) {
  const after = failedEdge ? { ...topology, edges: topology.edges.filter(edge => edge.id !== failedEdge) } : topology;
  return (topology.siteLinks ?? []).filter(link => link.transport === "vpn").map(link => {
    const a = topology.nodes.find(node => node.id === link.source), b = topology.nodes.find(node => node.id === link.target);
    const label = `${a?.data.hostname ?? link.source} ↔ ${b?.data.hostname ?? link.target}`;
    const tunnels = (a?.data.firewall?.vpn ?? []).flatMap(left => (b?.data.firewall?.vpn ?? []).filter(right => {
      const local = a?.data.ports.find(port => port.enabled && port.name === left.interface), remote = b?.data.ports.find(port => port.enabled && port.name === right.interface);
      return local?.address === right.remoteGateway && remote?.address === left.remoteGateway && left.localNetwork === right.remoteNetwork && left.remoteNetwork === right.localNetwork && left.localPrefix === right.remotePrefix && left.remotePrefix === right.localPrefix;
    }).map(right => ({ name: left.name, local: `${left.localNetwork}/${left.localPrefix}`, remote: `${left.remoteNetwork}/${left.remotePrefix}`, baseline: hasDirectIpv4Adjacency(topology, link.source, left.interface, link.target, right.interface), after: hasDirectIpv4Adjacency(after, link.source, left.interface, link.target, right.interface) })));
    return { label, tunnels };
  });
}
