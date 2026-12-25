import { ciscoAdapter } from "../vendors/cisco.ts";
import { buildTemplate, defaultsFor } from "./templates.ts";
import { listDhcpLeases, simulatePing } from "./simulation.ts";
import type { DeviceKind } from "./model.ts";
import type { NetworkNode, Topology } from "./projects.ts";

export type LabId = "vlan" | "dhcp" | "firewall";
type Translation = { fr: string; en: string };
export interface LearningLab {
  id: LabId;
  title: Translation;
  task: Translation;
  correction: Translation;
}

export const learningLabs: LearningLab[] = [
  {
    id: "vlan",
    title: { fr: "VLAN et connectivité", en: "VLAN connectivity" },
    task: {
      fr: "PC1 et PC2 doivent communiquer dans le VLAN 10. Corrigez le port de PC2 sur SW1.",
      en: "PC1 and PC2 must communicate on VLAN 10. Correct the PC2 port on SW1.",
    },
    correction: {
      fr: "Dans SW1, affectez le port relié à PC2 au VLAN 10 en mode access. Les deux postes utilisent le même sous-réseau.",
      en: "On SW1, set the port connected to PC2 to access VLAN 10. Both clients use the same subnet.",
    },
  },
  {
    id: "dhcp",
    title: { fr: "Attribution DHCP", en: "DHCP addressing" },
    task: {
      fr: "Configurez sur R1 un pool DHCP pour 192.168.10.0/24, de .10 à .20, avec la passerelle 192.168.10.1. PC1 doit joindre PC2.",
      en: "Configure a DHCP pool on R1 for 192.168.10.0/24, from .10 to .20, with gateway 192.168.10.1. PC1 must reach PC2.",
    },
    correction: {
      fr: "Ajoutez le pool sur R1 avec le réseau 192.168.10.0/24, la plage 192.168.10.10–192.168.10.20 et la passerelle 192.168.10.1. Laissez DHCP activé sur PC1.",
      en: "Add the pool on R1 with network 192.168.10.0/24, range 192.168.10.10–192.168.10.20 and gateway 192.168.10.1. Keep DHCP enabled on PC1.",
    },
  },
  {
    id: "firewall",
    title: { fr: "Filtrage d’une DMZ", en: "DMZ firewall filtering" },
    task: {
      fr: "Autorisez uniquement le ping du LAN vers la DMZ. PC1 doit joindre WEB1. Le poste GUEST1 doit rester séparé de PC1 et WEB1. Retirez la règle trop large du réseau invité.",
      en: "Allow only ping from LAN to DMZ. PC1 must reach WEB1. GUEST1 must remain separate from PC1 and WEB1. Remove the overly broad guest rule.",
    },
    correction: {
      fr: "Supprimez la règle GUEST-LAN trop large. Créez une règle de port2 vers port4, source LAN, destination DMZ, service PING, sans NAT. Le refus implicite bloque les autres flux.",
      en: "Remove the broad GUEST-LAN rule. Add a port2-to-port4 rule from LAN to DMZ with PING only and no NAT. The implicit deny blocks other flows.",
    },
  },
];

function node(id: string, kind: DeviceKind, x: number, y: number): NetworkNode {
  return { id, type: "device", position: { x, y }, data: ciscoAdapter.createDevice(kind, id) };
}

function link(topology: Topology, a: NetworkNode, ai: number, b: NetworkNode, bi: number) {
  const source = a.data.ports[ai], target = b.data.ports[bi];
  source.enabled = true;
  target.enabled = true;
  topology.edges.push({
    id: `${a.id}-${ai}-${b.id}-${bi}`,
    source: a.id, target: b.id, sourceHandle: source.name, targetHandle: target.name,
  });
}

/** Create a separate, deliberately incomplete design for each exercise. */
export function createLearningTopology(id: LabId): Topology {
  if (id === "firewall") {
    const topology = buildTemplate({ ...defaultsFor("office"), windows: false });
    const guestSwitch = topology.nodes.find(node => node.data.hostname === "GSW1")!;
    const firewall = topology.nodes.find(node => node.data.hostname === "FW1")!;
    const guest = node("GUEST1", "pc", 600, 650);
    guest.data.ports[0].address = "10.1.20.20";
    guest.data.ports[0].gateway = "10.1.20.1";
    guest.data.ports[0].enabled = true;
    guestSwitch.data.ports[2].vlan = 20;
    topology.nodes.push(guest);
    link(topology, guestSwitch, 2, guest, 0);
    firewall.data.firewall!.policies.unshift({
      name: "GUEST-LAN", from: "port3", to: "port2", source: "GUEST",
      destination: "LAN", services: ["ALL"], action: "accept", nat: false,
    });
    return topology;
  }
  const sw = node("SW1", "switch", 300, 100);
  const a = node("PC1", "pc", 600, 0);
  const b = node("PC2", "pc", 600, 200);
  sw.data.vlans = [{ id: 10, name: "USERS" }, { id: 20, name: "OTHER" }];
  sw.data.ports[0].vlan = 10;
  sw.data.ports[1].vlan = id === "vlan" ? 20 : 10;
  Object.assign(a.data.ports[0], { address: "192.168.10.2", prefix: 24 });
  Object.assign(b.data.ports[0], { address: "192.168.10.3", prefix: 24 });
  const topology: Topology = { nodes: [sw, a, b], edges: [] };
  link(topology, sw, 0, a, 0);
  link(topology, sw, 1, b, 0);
  if (id === "dhcp") {
    const router = node("R1", "router", 0, 100);
    Object.assign(router.data.ports[0], { address: "192.168.10.1", prefix: 24 });
    sw.data.ports[2].vlan = 10;
    Object.assign(a.data.ports[0], { address: "", gateway: "", dhcp: true });
    topology.nodes.push(router);
    link(topology, router, 0, sw, 2);
  }
  return topology;
}

export interface LabCheck {
  passed: boolean;
  checks: { passed: boolean; label: Translation }[];
}

export function checkLearningLab(id: LabId, topology: Topology): LabCheck {
  const checks: LabCheck["checks"] = [];
  const check = (passed: boolean, fr: string, en: string) => checks.push({ passed, label: { fr, en } });
  const find = (name: string) => topology.nodes.find(node => node.data.hostname === name);
  const reachable = (source: string, target: string) => simulatePing(topology, source, target).status === "reachable";
  const blocked = (source: string, target: string) => simulatePing(topology, source, target).status === "blocked";
  if (id === "vlan") {
    const sw = find("SW1");
    const clientPort = (name: string) => {
      const client = find(name);
      const edge = topology.edges.find(edge =>
        (edge.source === sw?.id && edge.target === client?.id) ||
        (edge.target === sw?.id && edge.source === client?.id));
      const port = edge?.source === sw?.id ? edge?.sourceHandle : edge?.targetHandle;
      return sw?.data.ports.find(item => item.name === port);
    };
    check([clientPort("PC1"), clientPort("PC2")].every(port => port?.mode === "access" && port.vlan === 10),
      "Les ports des deux postes sont en VLAN 10.", "Both client ports use access VLAN 10.");
    check(reachable("PC1", "PC2"), "Le ping local passe.", "The local ping succeeds.");
  } else if (id === "dhcp") {
    const client = find("PC1")?.data.ports[0];
    const pool = find("R1")?.data.dhcpPools?.find(item =>
      item.address === "192.168.10.0" && item.prefix === 24 &&
      item.first === "192.168.10.10" && item.last === "192.168.10.20" && item.gateway === "192.168.10.1");
    let lease: ReturnType<typeof listDhcpLeases>[number] | undefined;
    try { lease = listDhcpLeases(topology).find(item => item.hostname === "PC1"); }
    catch { /* An invalid DHCP configuration cannot pass the exercise. */ }
    check(!!client?.dhcp, "PC1 utilise DHCP.", "PC1 uses DHCP.");
    check(!!pool && !!lease?.address && lease.gateway === "192.168.10.1",
      "Le pool de R1 attribue une adresse avec la bonne passerelle.", "R1 assigns an address with the correct gateway.");
    check(reachable("PC1", "PC2"), "PC1 peut joindre PC2.", "PC1 can reach PC2.");
  } else {
    const fw = find("FW1")?.data.firewall;
    const scoped = fw?.policies.some(policy => {
      const source = fw.objects.find(object => object.name === policy.source);
      const destination = fw.objects.find(object => object.name === policy.destination);
      return policy.from === "port2" && policy.to === "port4" && policy.action === "accept" &&
        !policy.nat && policy.services.length === 1 && policy.services[0] === "PING" &&
        source?.address === "10.1.10.0" && source.prefix === 24 &&
        destination?.address === "10.1.30.0" && destination.prefix === 24;
    });
    const excessive = fw?.policies.some(policy => {
      if (policy.action !== "accept") return false;
      if (policy.from === "port3" && ["port2", "port4"].includes(policy.to)) return true;
      if (policy.from !== "port2" || policy.to !== "port4") return false;
      const source = fw.objects.find(object => object.name === policy.source);
      const destination = fw.objects.find(object => object.name === policy.destination);
      return policy.nat || policy.services.length !== 1 || policy.services[0] !== "PING" ||
        source?.address !== "10.1.10.0" || source.prefix !== 24 ||
        destination?.address !== "10.1.30.0" || destination.prefix !== 24;
    });
    check(!!scoped && !excessive, "Une règle autorise uniquement PING de LAN vers DMZ, sans NAT.",
      "A rule allows only PING from LAN to DMZ without NAT.");
    check(reachable("PC1", "WEB1"), "PC1 peut joindre WEB1.", "PC1 can reach WEB1.");
    check(blocked("GUEST1", "PC1") && blocked("GUEST1", "WEB1"),
      "GUEST1 reste séparé de PC1 et WEB1.", "GUEST1 remains isolated from PC1 and WEB1.");
  }
  return { passed: checks.every(item => item.passed), checks };
}
