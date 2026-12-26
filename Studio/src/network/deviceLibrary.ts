import type { Device } from "./model.ts";
import { readDevice, type Topology } from "./projects.ts";
import { sitesOf } from "./audit.ts";
import { previewBulkPorts, type BulkPortChange } from "./bulkPorts.ts";

export interface DevicePreset { id: string; name: string; device: Device }
const key = "network-studio-device-presets-v1";
export function readDevicePresets(raw: string | null): DevicePreset[] {
  if (!raw) return [];
  if (raw.length > 2_000_000) throw new Error("Bibliothèque trop volumineuse.");
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.length > 30) throw new Error("Bibliothèque invalide.");
  const presets = parsed.map(item => {
    if (!item || typeof item.id !== "string" || !item.id || item.id.length > 120 || typeof item.name !== "string" || !item.name.trim() || item.name.length > 120) throw new Error("Modèle invalide.");
    return { id: item.id, name: item.name, device: readDevice(item.device) };
  });
  if (new Set(presets.map(item => item.id)).size !== presets.length) throw new Error("Identifiants dupliqués.");
  return presets;
}
export function loadDevicePresets() { return readDevicePresets(localStorage.getItem(key)); }
export function saveDevicePresets(presets: DevicePreset[]) {
  const clean = readDevicePresets(JSON.stringify(presets));
  localStorage.setItem(key, JSON.stringify(clean));
}
export function addPresetDevice(topology: Topology, preset: DevicePreset, hostname: string, siteId: string, id: string): Topology {
  if (!/^[a-zA-Z][a-zA-Z0-9-]{0,62}$/.test(hostname) || topology.nodes.some(node => node.data.hostname.toLowerCase() === hostname.toLowerCase() || node.id === id) || !sitesOf(topology).some(site => site.id === siteId) || !id || topology.nodes.length >= 1500) throw new Error("Nom, site ou identifiant invalide ou utilisé.");
  const data = readDevice(preset.device);
  data.hostname = hostname; data.siteId = siteId;
  const x = topology.nodes.length ? Math.max(...topology.nodes.map(node => node.position.x)) + 220 : 80;
  return { ...topology, nodes: [...topology.nodes, { id, type: "device", position: { x, y: 120 }, data }] };
}

export function previewDeviceBatch(topology: Topology, ids: string[], change: BulkPortChange) {
  if (ids.length < 2 || new Set(ids).size !== ids.length) throw new Error("Sélectionnez au moins deux switches distincts.");
  const results = ids.map(id => {
    const node = topology.nodes.find(item => item.id === id);
    if (!node) throw new Error("Équipement introuvable.");
    const preview = previewBulkPorts(node.data, change);
    return { id, name: node.data.hostname, ...preview };
  });
  const byId = new Map(results.map(result => [result.id, result]));
  return { results, topology: { ...topology, nodes: topology.nodes.map(node => byId.has(node.id) ? { ...node, data: { ...node.data, ports: byId.get(node.id)!.ports } } : node) } };
}
