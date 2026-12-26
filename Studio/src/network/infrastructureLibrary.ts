import { readTopology, snapshotTopology, type NetworkNode, type Topology, type Project } from "./projects.ts";
import { vendors } from "../vendors/index.ts";
import { resizeDevicePorts } from "./portLayouts.ts";
import { validateWizardOptions, defaultsFor } from "./templates.ts";

export interface InfrastructurePreset { id: string; name: string; topology: Topology }
const storage = "network-studio-infrastructure-presets-v1";
export function readInfrastructurePresets(raw: string | null): InfrastructurePreset[] {
  if (!raw) return [];
  if (raw.length > 3_000_000) throw new Error("Bibliothèque d’infrastructures trop volumineuse.");
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.length > 10) throw new Error("Bibliothèque d’infrastructures invalide.");
  const result = parsed.map(item => {
    if (!item || typeof item.id !== "string" || !item.id || item.id.length > 120 || typeof item.name !== "string" || !item.name.trim() || item.name.length > 120) throw new Error("Modèle d’infrastructure invalide.");
    return { id: item.id, name: item.name, topology: readTopology(item.topology) };
  });
  if (new Set(result.map(item => item.id)).size !== result.length) throw new Error("Identifiants de modèles dupliqués.");
  return result;
}
export function loadInfrastructurePresets() { return readInfrastructurePresets(localStorage.getItem(storage)); }
export function saveInfrastructurePresets(presets: InfrastructurePreset[]) {
  const clean = readInfrastructurePresets(JSON.stringify(presets));
  localStorage.setItem(storage, JSON.stringify(clean));
}
export function instantiateInfrastructure(preset: InfrastructurePreset, name: string, id: string): Project {
  if (!name.trim() || name.length > 120 || !id) throw new Error("Nom de projet invalide.");
  return { id, name: name.trim(), topology: readTopology(snapshotTopology(preset.topology)) };
}

export type SpecializedDesign = "mikrotik-branch" | "redundant-wan";
/** Local, private-addressed starting points; no internet or live credentials. */
export function buildSpecializedDesign(kind: SpecializedDesign, addressBase: string): Topology {
  const { first, second } = validateWizardOptions({ ...defaultsFor(kind === "redundant-wan" ? "multisite" : "office"), addressBase, siteCount: kind === "redundant-wan" ? 2 : 1 });
  const base = `${first}.${second}`;
  const topology: Topology = { nodes: [], edges: [], sites: [{ id: "site-a", name: "Site A", network: `${base}.0.0`, prefix: 16 }], siteLinks: [] };
  function node(data: NetworkNode["data"], siteId: string, x: number, y: number) {
    const item: NetworkNode = { id: data.hostname, type: "device", position: { x, y }, data: { ...data, siteId } };
    topology.nodes.push(item); return item;
  }
  function link(a: NetworkNode, i: number, b: NetworkNode, j: number) {
    const left = a.data.ports[i], right = b.data.ports[j];
    left.enabled = right.enabled = true;
    topology.edges.push({ id: `${a.id}-${i}-${b.id}-${j}`, source: a.id, target: b.id, sourceHandle: left.name, targetHandle: right.name });
  }
  if (kind === "mikrotik-branch") {
    const router = node(vendors.mikrotik.createDevice("router", "MT1"), "site-a", 120, 40);
    const sw = node(vendors.cisco.createDevice("switch", "SW1"), "site-a", 120, 200);
    sw.data.vlans = [{ id: 10, name: "USERS" }, { id: 20, name: "LAB" }];
    Object.assign(sw.data.ports[0], { mode: "trunk", allowedVlans: "10,20" });
    router.data.ports[0].subinterfaces = [10, 20].map(vlan => ({ vlan, address: `${base}.${vlan}.1`, prefix: 24, enabled: true }));
    router.data.dhcpPools = [10, 20].map(vlan => ({ name: `POOL${vlan}`, address: `${base}.${vlan}.0`, prefix: 24, gateway: `${base}.${vlan}.1`, first: `${base}.${vlan}.10`, last: `${base}.${vlan}.200`, dns: "" }));
    link(router, 0, sw, 0);
    for (const [index, vlan] of [10, 20].entries()) {
      const pc = node(vendors.cisco.createDevice("pc", `PC${index + 1}`), "site-a", index * 240, 380);
      pc.data.ports[0].dhcp = true; sw.data.ports[index + 1].vlan = vlan;
      link(sw, index + 1, pc, 0);
    }
  } else {
    const other = `${first}.${second + 1}`;
    topology.sites!.push({ id: "site-b", name: "Site B", network: `${other}.0.0`, prefix: 16 });
    const a = node(resizeDevicePorts(vendors.cisco.createDevice("router", "R1"), 3), "site-a", 120, 100);
    const b = node(resizeDevicePorts(vendors.cisco.createDevice("router", "R2"), 3), "site-b", 480, 100);
    const transit = first === 172 && (second === 30 || second === 31) ? "10.255.254" : "172.31.254";
    for (const [router, local, suffix, site, x] of [[a, base, 1, "site-a", 120], [b, other, 2, "site-b", 480]] as const) {
      const remote = router === a ? other : base;
      Object.assign(router.data.ports[0], { address: `${local}.10.1`, prefix: 24 });
      Object.assign(router.data.ports[1], { address: `${transit}.${suffix}`, prefix: 30 });
      Object.assign(router.data.ports[2], { address: `${transit}.${suffix + 4}`, prefix: 30 });
      router.data.routes = [1, 200].map((distance, index) => ({ network: `${remote}.10.0`, prefix: 24, nextHop: `${transit}.${3 - suffix + index * 4}`, distance }));
      const pc = node(vendors.cisco.createDevice("pc", `PC${suffix}`), site, x, 320);
      Object.assign(pc.data.ports[0], { address: `${local}.10.2`, prefix: 24, gateway: `${local}.10.1` }); link(router, 0, pc, 0);
    }
    link(a, 1, b, 1); link(a, 2, b, 2);
    topology.siteLinks!.push({ id: "wan-plan", source: a.id, target: b.id, transport: "wan" });
    topology.flowTests = [{ id: "baseline", name: "Inter-site", source: "PC1", target: "PC2", protocol: "icmp", sourcePort: 49152, destinationPort: 443, expected: "reachable" }, { id: "backup", name: "WAN backup", source: "PC1", target: "PC2", protocol: "icmp", sourcePort: 49152, destinationPort: 443, expected: "reachable", failureEdge: topology.edges.at(-2)!.id }];
  }
  return readTopology(topology);
}
