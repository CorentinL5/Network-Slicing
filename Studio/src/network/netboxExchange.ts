import type { DeviceKind } from "./model.ts";
import { ipv4ToNumber } from "./model.ts";
import type { Topology } from "./projects.ts";
import { parseIpv6Cidr } from "./ipv6.ts";
import { validateHost } from "./validation.ts";
import { vendors } from "../vendors/index.ts";

type Row = Record<string, unknown>;
export interface NetboxDevice { id: number; name: string }
export interface NetboxInterface { id: number; deviceId: number; name: string; enabled: boolean; type?: string; mode?: string; untagged?: number; tagged: number[] }
export interface NetboxAddress { interfaceId: number; cidr: string }
export interface NetboxCable { a: number; b: number }
export interface NetboxSnapshot { devices: NetboxDevice[]; interfaces: NetboxInterface[]; addresses: NetboxAddress[]; cables: NetboxCable[]; warnings: string[] }
export interface NetboxMapping {
  devices: Record<number, { vendor: string; kind: DeviceKind } | null>;
  interfaces: Record<number, string | null>;
}
const object = (value: unknown): Row => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Row : {};
const id = (value: unknown): number => {
  if (!Number.isSafeInteger(value) || Number(value) < 1) throw new Error("Identifiant NetBox invalide.");
  return Number(value);
};
const name = (value: unknown): string => {
  if (typeof value !== "string" || !value.trim() || value.length > 255) throw new Error("Nom NetBox invalide.");
  return value;
};
function rows(value: unknown, label: string): Row[] {
  const envelope = object(value);
  if (envelope.next) throw new Error(label + " : export paginé incomplet. Rassemblez toutes les pages.");
  const array = Array.isArray(value) ? value : envelope.results;
  if (!Array.isArray(array) || array.length > 10000 || array.some(item => !item || typeof item !== "object" || Array.isArray(item)))
    throw new Error(label + " : tableau ou réponse API NetBox attendu.");
  return array.map(object);
}
function uniqueIds(items: { id: number }[], label: string) {
  if (new Set(items.map(item => item.id)).size !== items.length) throw new Error(label + " : identifiants dupliqués.");
}
function choice(value: unknown): string | undefined {
  const raw = typeof value === "string" ? value : object(value).value;
  return typeof raw === "string" ? raw : undefined;
}
function vid(value: unknown): number {
  const n = id(object(value).vid);
  if (n > 4094) throw new Error("VLAN NetBox invalide.");
  return n;
}

/** Read only the fields needed for a local topology. Ignore unrelated API fields. */
export function readNetboxSnapshot(value: unknown): NetboxSnapshot {
  const data = object(value), warnings: string[] = [];
  const devices = rows(data.devices, "devices").map(row => ({ id: id(row.id), name: name(row.name) }));
  uniqueIds(devices, "devices");
  const deviceIds = new Set(devices.map(item => item.id));
  const interfaces = rows(data.interfaces, "interfaces").map(row => {
    const deviceId = id(object(row.device).id ?? row.device);
    if (!deviceIds.has(deviceId)) throw new Error("Interface liée à un équipement absent.");
    const tagged = Array.isArray(row.tagged_vlans) ? row.tagged_vlans.map(vid) : [];
    return { id: id(row.id), deviceId, name: name(row.name), enabled: row.enabled === true, type: choice(row.type),
      mode: choice(row.mode), untagged: row.untagged_vlan ? vid(row.untagged_vlan) : undefined, tagged };
  });
  uniqueIds(interfaces, "interfaces");
  const interfaceIds = new Set(interfaces.map(item => item.id));
  const addresses: NetboxAddress[] = [];
  for (const row of rows(data.ipAddresses ?? [], "ipAddresses")) {
    if (row.vrf != null) throw new Error("Les adresses dans une VRF ne sont pas prises en charge. Excluez-les du fichier.");
    if (row.assigned_object_type !== "dcim.interface") { warnings.push("Adresse hors interface physique ignorée."); continue; }
    const interfaceId = id(row.assigned_object_id ?? object(row.assigned_object).id);
    if (!interfaceIds.has(interfaceId)) throw new Error("Adresse liée à une interface absente.");
    const cidr = name(row.address);
    validateCidr(cidr);
    addresses.push({ interfaceId, cidr });
  }
  const cables: NetboxCable[] = [];
  for (const row of rows(data.cables ?? [], "cables")) {
    const endpoint = (value: unknown): number | undefined => {
      if (!Array.isArray(value) || value.length !== 1) return undefined;
      const term = object(value[0]);
      return term.object_type === "dcim.interface" ? id(term.object_id ?? object(term.object).id) : undefined;
    };
    const a = endpoint(row.a_terminations), b = endpoint(row.b_terminations);
    if (!a || !b || a === b || !interfaceIds.has(a) || !interfaceIds.has(b)) {
      warnings.push("Câble non direct ou hors périmètre ignoré."); continue;
    }
    cables.push({ a, b });
  }
  return { devices, interfaces, addresses, cables, warnings: [...new Set(warnings)] };
}
function validateCidr(cidr: string): 4 | 6 {
  if (cidr.includes(":")) { parseIpv6Cidr(cidr); return 6; }
  const [address, prefix, extra] = cidr.split("/");
  if (extra !== undefined || !/^\d{1,2}$/.test(prefix ?? "")) throw new Error("CIDR IPv4 invalide.");
  ipv4ToNumber(address);
  validateHost(address, Number(prefix));
  return 4;
}

/** Build a new topology. Every device and interface must be mapped or explicitly skipped. */
export function importNetbox(snapshot: NetboxSnapshot, mapping: NetboxMapping): Topology {
  const nodes: Topology["nodes"] = [], edges: Topology["edges"] = [];
  const ports = new Map<number, { nodeId: string; name: string }>();
  const hostnames = new Set<string>();
  for (const device of snapshot.devices) {
    if (!(device.id in mapping.devices)) throw new Error("Associez ou ignorez chaque équipement.");
    const map = mapping.devices[device.id];
    if (!map) continue;
    const adapter = vendors[map.vendor];
    if (!adapter || !adapter.deviceKinds.includes(map.kind)) throw new Error("Profil de constructeur inconnu.");
    if (!/^[a-zA-Z][a-zA-Z0-9-]{0,62}$/.test(device.name) || hostnames.has(device.name.toLowerCase()))
      throw new Error("Nom d’équipement incompatible ou dupliqué : " + device.name);
    hostnames.add(device.name.toLowerCase());
    const data = adapter.createDevice(map.kind, device.name);
    const used = new Set<string>();
    for (const iface of snapshot.interfaces.filter(item => item.deviceId === device.id)) {
      if (!(iface.id in mapping.interfaces)) throw new Error("Associez ou ignorez chaque interface.");
      const portName = mapping.interfaces[iface.id];
      if (!portName) continue;
      if (iface.type && ["virtual", "lag", "bridge", "gre", "ipip", "tunnel", "vxlan", "wireguard", "other"].includes(iface.type))
        throw new Error("Type d’interface non physique ou inconnu : " + iface.name + ". Ignorez ce port.");
      const port = data.ports.find(item => item.name === portName);
      if (!port || used.has(portName)) throw new Error("Association de port invalide ou dupliquée : " + iface.name);
      used.add(portName);
      port.enabled = iface.enabled;
      if (iface.mode === "access" || iface.mode === "tagged") {
        port.mode = iface.mode === "access" ? "access" : "trunk";
        port.vlan = iface.untagged ?? 1;
        if (port.mode === "trunk") {
          port.nativeVlan = iface.untagged ?? 1;
          const vlans = [...new Set([...(iface.untagged ? [iface.untagged] : []), ...iface.tagged])];
          if (!vlans.length) throw new Error("Trunk sans VLAN explicite : " + iface.name);
          port.allowedVlans = vlans.join(",");
        }
        for (const vid of [port.vlan, ...iface.tagged])
          if (vid !== 1 && !data.vlans.some(vlan => vlan.id === vid)) data.vlans.push({ id: vid, name: "VLAN_" + vid });
      } else if (iface.mode && iface.mode !== "tagged-all") throw new Error("Mode NetBox non pris en charge : " + iface.mode);
      else if (iface.mode === "tagged-all") throw new Error("Trunk tagged-all non pris en charge. Excluez cette interface.");
      const families = new Set<number>();
      for (const { cidr } of snapshot.addresses.filter(item => item.interfaceId === iface.id)) {
        const family = validateCidr(cidr);
        if (families.has(family)) throw new Error("Plusieurs adresses de même famille sur " + iface.name);
        families.add(family);
        if (family === 6) port.ipv6 = cidr;
        else {
          const [address, prefix] = cidr.split("/");
          port.address = address; port.prefix = Number(prefix);
        }
      }
      ports.set(iface.id, { nodeId: "netbox-" + device.id, name: port.name });
    }
    const i = nodes.length;
    nodes.push({ id: "netbox-" + device.id, type: "device", position: { x: (i % 4) * 260, y: Math.floor(i / 4) * 180 }, data });
  }
  const connected = new Set<number>();
  for (const cable of snapshot.cables) {
    const a = ports.get(cable.a), b = ports.get(cable.b);
    if (!a || !b) continue;
    if (connected.has(cable.a) || connected.has(cable.b)) throw new Error("Plusieurs câbles sur une interface.");
    connected.add(cable.a); connected.add(cable.b);
    edges.push({ id: "netbox-cable-" + edges.length, source: a.nodeId, sourceHandle: a.name, target: b.nodeId, targetHandle: b.name });
  }
  if (!nodes.length) throw new Error("Aucun équipement sélectionné.");
  return { nodes, edges };
}

export interface NetboxIds { site: number; role: number; deviceType: number }
export interface NetboxRequest { key: string; endpoint: string; body: Row }
export interface NetboxPlan { format: "network-studio-netbox-plan-1"; requests: NetboxRequest[]; warnings: string[] }
const ref = (key: string) => ({ $ref: key });

/** Produce a reviewable API plan. Resolve references to returned NetBox IDs before use. */
export function exportNetboxPlan(topology: Topology, ids: Record<string, NetboxIds>): NetboxPlan {
  const devices: NetboxRequest[] = [], vlans: NetboxRequest[] = [], interfaces: NetboxRequest[] = [];
  const addresses: NetboxRequest[] = [], cables: NetboxRequest[] = [];
  const vlanKeys = new Set<string>(), portKeys = new Map<string, string>();
  const warnings = new Set<string>([
    "Les types d’interface sont définis sur other. Vérifiez-les dans NetBox.",
    "Les services, configurations, racks et routes ne sont pas exportés.",
    "Un type d’équipement peut créer des interfaces automatiquement. Recherchez les objets existants et réutilisez ou modifiez leurs identifiants avant de créer des interfaces.",
    "Ce plan est local. Résolvez chaque $ref avec l’identifiant retourné par la requête précédente. Vérifiez les objets existants avant toute création.",
  ]);
  for (const node of topology.nodes) {
    const mapping = ids[node.id];
    if (!mapping) throw new Error("Identifiants NetBox manquants pour " + node.data.hostname);
    const site = id(mapping.site), role = id(mapping.role), deviceType = id(mapping.deviceType);
    const deviceKey = "device:" + node.id;
    devices.push({ key: deviceKey, endpoint: "/api/dcim/devices/", body: {
      name: node.data.hostname, site, role, device_type: deviceType, status: "active",
    } });
    const vlanRef = (vid: number) => {
      if (!Number.isInteger(vid) || vid < 1 || vid > 4094) throw new Error("VLAN invalide.");
      const key = "vlan:" + site + ":" + vid;
      if (!vlanKeys.has(key)) {
        vlanKeys.add(key);
        const vlan = node.data.vlans.find(item => item.id === vid);
        vlans.push({ key, endpoint: "/api/ipam/vlans/", body: { site, vid, name: vlan?.name ?? "VLAN_" + vid } });
      }
      return ref(key);
    };
    for (const port of node.data.ports) {
      const key = "interface:" + JSON.stringify([node.id, port.name]);
      portKeys.set(JSON.stringify([node.id, port.name]), key);
      const body: Row = { device: ref(deviceKey), name: port.name, type: "other", enabled: port.enabled };
      if (port.mode === "access") { body.mode = "access"; body.untagged_vlan = vlanRef(port.vlan); }
      if (port.mode === "trunk") {
        const tagged = port.allowedVlans.split(",").map(value => {
          if (!/^\d+$/.test(value.trim())) throw new Error("Liste VLAN invalide.");
          return Number(value.trim());
        });
        const native = port.nativeVlan ?? 1;
        body.mode = "tagged";
        if (tagged.includes(native)) body.untagged_vlan = vlanRef(native);
        body.tagged_vlans = [...new Set(tagged.filter(value => value !== native))].map(vlanRef);
      }
      interfaces.push({ key, endpoint: "/api/dcim/interfaces/", body });
      const cidrs = [...(port.address ? [port.address + "/" + port.prefix] : []), ...(port.ipv6 ? [port.ipv6] : [])];
      for (const cidr of cidrs) {
        validateCidr(cidr);
        addresses.push({ key: "address:" + addresses.length, endpoint: "/api/ipam/ip-addresses/", body: {
          address: cidr, assigned_object_type: "dcim.interface", assigned_object_id: ref(key),
        } });
      }
      if (port.subinterfaces?.length) warnings.add("Les sous-interfaces ne sont pas exportées.");
    }
  }
  const used = new Set<string>();
  for (const edge of topology.edges) {
    const a = portKeys.get(JSON.stringify([edge.source, edge.sourceHandle]));
    const b = portKeys.get(JSON.stringify([edge.target, edge.targetHandle]));
    if (!a || !b || a === b || used.has(a) || used.has(b)) throw new Error("Câble invalide ou port déjà connecté.");
    used.add(a); used.add(b);
    cables.push({ key: "cable:" + cables.length, endpoint: "/api/dcim/cables/", body: {
      a_terminations: [{ object_type: "dcim.interface", object_id: ref(a) }],
      b_terminations: [{ object_type: "dcim.interface", object_id: ref(b) }],
    } });
  }
  return { format: "network-studio-netbox-plan-1", requests: [...devices, ...vlans, ...interfaces, ...addresses, ...cables], warnings: [...warnings] };
}
