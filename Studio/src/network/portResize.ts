import { resizeDevicePorts } from "./portLayouts.ts";
import { emptyPhysical, type Medium } from "./physical.ts";
import type { Topology } from "./projects.ts";

export function resizeTopologyDevice(topology: Topology, id: string, count: number, uplinks = 0, uplinkType: "Gi" | "Te" = "Gi"): Topology {
  const node = topology.nodes.find(item => item.id === id);
  if (!node) throw new Error("Équipement introuvable.");
  const device = node.data;
  const resized = resizeDevicePorts(device, count, uplinks, uplinkType);
  const remaining = new Set(resized.ports.map(port => port.name));
  const removed = device.ports.filter(port => !remaining.has(port.name));
  const references = new Set([
    device.nat?.outside,
    ...(device.vrrp ?? []).map(group => group.interface),
    ...(device.bundles ?? []).flatMap(bundle => bundle.ports),
    ...(device.firewall?.policies ?? []).flatMap(policy => [policy.from, policy.to]),
    ...(device.firewall?.vips ?? []).map(vip => vip.interface),
    ...(device.firewall?.vpn ?? []).map(vpn => vpn.interface),
    ...(device.firewall?.relays ?? []).map(relay => relay.interface),
    ...(device.firewall?.sdwan?.members ?? []).map(member => member.interface),
  ]);
  for (const port of removed) {
    const wired = topology.edges.some(edge =>
      (edge.source === id && edge.sourceHandle === port.name) ||
      (edge.target === id && edge.targetHandle === port.name));
    const physical = topology.physical?.ports.some(profile => profile.nodeId === id && profile.port === port.name);
    if (wired || physical || references.has(port.name))
      throw new Error(`${port.name} : retirez d’abord la liaison, le profil physique ou les références de configuration.`);
    const configured = device.vendor !== "generic-unmanaged" && (port.enabled || port.address || port.ipv6 ||
      port.gateway || port.dhcp || port.dhcpRelay || port.vlan !== 1 || port.mode === "trunk" ||
      !!port.subinterfaces?.length || port.nativeVlan !== undefined || port.ospfArea !== undefined ||
      port.natRole || port.aclIn || port.portfast || port.zone || port.vrf || port.ipv6Advertisement ||
      !["", "1"].includes(port.allowedVlans));
    if (configured) throw new Error(`${port.name} : désactivez et effacez ses paramètres avant de le retirer.`);
  }
  return { ...topology, nodes: topology.nodes.map(item => item.id === id ? { ...item, data: resized } : item) };
}

export function setDeclaredPortMedia(topology: Topology, id: string, name: string, media: Medium[]): Topology {
  if (!topology.nodes.find(node => node.id === id)?.data.ports.some(port => port.name === name))
    throw new Error("Port introuvable.");
  if (new Set(media).size !== media.length || media.some(medium => !["copper", "fiber", "dac"].includes(medium)))
    throw new Error("Support physique invalide.");
  const plan = topology.physical ?? emptyPhysical();
  const old = plan.ports.find(profile => profile.nodeId === id && profile.port === name);
  if (!media.length && (old?.poeMaxWatts !== undefined || old?.drawWatts !== undefined))
    throw new Error("Ce port contient des informations PoE. Modifiez son profil dans les outils physiques.");
  if (media.length && plan.cables.some(cable => !media.includes(cable.medium) &&
    topology.edges.some(edge => edge.id === cable.edgeId &&
      ((edge.source === id && edge.sourceHandle === name) || (edge.target === id && edge.targetHandle === name)))))
    throw new Error("Le support choisi est incompatible avec le câble déclaré.");
  return {
    ...topology,
    physical: {
      ...plan,
      ports: [...plan.ports.filter(profile => profile.nodeId !== id || profile.port !== name),
        ...(media.length ? [{ ...old, nodeId: id, port: name, media }] : [])],
    },
  };
}
