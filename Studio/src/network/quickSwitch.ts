import { vendors } from "../vendors/index.ts";
import { getGenericPortLayout, resizeDevicePorts } from "./portLayouts.ts";
import { prepareDeployment } from "./configurations.ts";
import { verificationCommands } from "./verification.ts";
import type { Topology } from "./projects.ts";

export const quickVendorIds = ["cisco", "huawei", "h3c", "aruba", "juniper", "alcatel"] as const;
export type QuickVendorId = typeof quickVendorIds[number];
export class QuickSwitchError extends Error {
  readonly french: string;
  constructor(message: string, french: string) { super(message); this.french = french; }
}
export interface QuickSwitchSpec {
  vendor: QuickVendorId;
  profile: string;
  hostname: string;
  portCount?: number;
  uplinkCount?: number;
  uplinkType?: "Gi" | "Te";
  vlans: { id: string; name: string }[];
  groups: { ports: string; mode: "access" | "trunk"; vlans: string }[];
}
export const defaultQuickSwitch = (): QuickSwitchSpec => ({
  vendor: "cisco", profile: "", hostname: "SW1",
  vlans: [{ id: "10", name: "USERS" }],
  groups: [{ ports: "1-4", mode: "access", vlans: "10" }, { ports: "8", mode: "trunk", vlans: "1,10" }],
});

export function parsePortSelection(value: string, count: number): number[] {
  const result = new Set<number>();
  for (const token of value.split(",")) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(token.trim());
    if (!match) throw new QuickSwitchError("Ports: expected numbers or ranges, e.g. 1-4,6.", "Ports : saisissez des numéros ou plages, par exemple 1-4,6.");
    const start = Number(match[1]), end = Number(match[2] ?? match[1]);
    if (start < 1 || end < start || end > count) throw new QuickSwitchError("Ports: range outside the selected hardware profile.", "Ports : plage hors du profil matériel sélectionné.");
    for (let index = start; index <= end; index++) {
      if (result.has(index - 1)) throw new QuickSwitchError("Ports: duplicate port in selection.", "Ports : un port est sélectionné plusieurs fois.");
      result.add(index - 1);
    }
  }
  return [...result];
}

export function quickSwitchDevice(spec: QuickSwitchSpec, hostname = spec.hostname) {
  if (!quickVendorIds.includes(spec.vendor)) throw new QuickSwitchError("Unsupported switch vendor.", "Constructeur de switch non pris en charge.");
  if (!/^[a-zA-Z][a-zA-Z0-9-]{0,62}$/.test(hostname)) throw new QuickSwitchError("Invalid hostname (letters, digits and hyphens).", "Nom invalide (lettres, chiffres et tirets).");
  const adapter = vendors[spec.vendor];
  const hardware = adapter.profiles?.find(item => item.kind === "switch" && item.id === spec.profile);
  if (spec.profile && !hardware) throw new QuickSwitchError("Unknown hardware profile.", "Profil matériel inconnu.");
  const base = adapter.createDevice("switch", hostname, hardware?.id);
  if (spec.portCount === undefined && spec.uplinkCount === undefined && spec.uplinkType === undefined) return base;
  const layout = getGenericPortLayout(base);
  if (hardware || !layout) throw new QuickSwitchError("Fixed hardware profile.", "Le profil matériel possède un nombre de ports fixe.");
  try {
    return resizeDevicePorts(base, spec.portCount ?? layout.count, spec.uplinkCount ?? layout.uplinkCount, spec.uplinkType ?? layout.uplinkType);
  } catch (error) {
    throw new QuickSwitchError("Invalid generic port layout.", (error as Error).message);
  }
}

export function prepareQuickSwitch(spec: QuickSwitchSpec) {
  const device = quickSwitchDevice(spec);
  if (spec.vlans.length > 128 || spec.groups.length > device.ports.length) throw new QuickSwitchError("Too many VLANs or port groups.", "Trop de VLAN ou de groupes de ports.");
  const ids = new Set([1]);
  const names = new Set(["default"]);
  for (const vlan of spec.vlans) {
    if (!/^\d{1,4}$/.test(vlan.id) || !/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(vlan.name))
      throw new QuickSwitchError("Invalid VLAN ID or name.", "Identifiant ou nom de VLAN invalide.");
    const id = Number(vlan.id);
    if (id < 2 || id > 4094 || ids.has(id) || names.has(vlan.name.toLowerCase()))
      throw new QuickSwitchError("Duplicate or invalid VLAN: " + id, "VLAN invalide ou dupliqué : " + id);
    ids.add(id); names.add(vlan.name.toLowerCase());
    device.vlans.push({ id, name: vlan.name });
  }
  const assigned = new Set<number>();
  for (const group of spec.groups) {
    if (group.mode !== "access" && group.mode !== "trunk") throw new QuickSwitchError("Invalid port mode.", "Mode de port invalide.");
    const values = group.vlans.split(",").map(value => value.trim());
    if (values.some(value => !/^\d{1,4}$/.test(value) || !ids.has(Number(value))) ||
        new Set(values.map(Number)).size !== values.length || (group.mode === "access" && values.length !== 1))
      throw new QuickSwitchError("Select defined VLANs. An access port requires one VLAN.", "Choisissez des VLAN définis. Un port access utilise exactement un VLAN.");
    for (const index of parsePortSelection(group.ports, device.ports.length)) {
      if (assigned.has(index)) throw new QuickSwitchError("A port belongs to more than one group: " + (index + 1), "Ce port appartient à plusieurs groupes : " + (index + 1));
      assigned.add(index);
      const port = device.ports[index];
      Object.assign(port, { enabled: true, mode: group.mode, vlan: group.mode === "access" ? Number(values[0]) : 1,
        allowedVlans: values.map(Number).join(",") });
    }
  }
  const topology: Topology = { nodes: [{ id: "quick-switch", type: "device", position: { x: 0, y: 0 }, data: device }], edges: [] };
  const prepared = prepareDeployment(topology);
  const errors = prepared.findings.filter(finding => finding.severity === "error");
  if (errors.length || !prepared.configurations[0]) throw new Error(errors.map(finding => finding.message).join("\n") || "Configuration unavailable.");
  return { topology, configuration: prepared.configurations[0], checks: verificationCommands(device),
    warnings: prepared.findings.filter(finding => finding.severity === "warning"), assigned: assigned.size, portCount: device.ports.length };
}

export interface SavedQuickSwitch { name: string; spec: QuickSwitchSpec }
const presetKey = "network-studio-quick-switch-v1";
export function readQuickSwitchPresets(source: string | null): SavedQuickSwitch[] {
  try {
    const parsed: unknown = JSON.parse(source ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 30).flatMap(item => {
      try {
        if (typeof item?.name !== "string" || !item.name.trim() || item.name.length > 60) return [];
        const raw = item.spec;
        if (!raw || !Array.isArray(raw.vlans) || !Array.isArray(raw.groups) || raw.vlans.length > 128 || raw.groups.length > 64) return [];
        const spec: QuickSwitchSpec = { vendor: raw.vendor, profile: raw.profile, hostname: raw.hostname,
          portCount: raw.portCount, uplinkCount: raw.uplinkCount, uplinkType: raw.uplinkType,
          vlans: raw.vlans.map((row: QuickSwitchSpec["vlans"][number]) => ({ id: row.id, name: row.name })),
          groups: raw.groups.map((row: QuickSwitchSpec["groups"][number]) => ({ ports: row.ports, mode: row.mode, vlans: row.vlans })) };
        if (typeof spec.hostname !== "string" || typeof spec.profile !== "string" ||
          spec.vlans.some(row => typeof row.id !== "string" || typeof row.name !== "string") ||
          spec.groups.some(row => typeof row.ports !== "string" || typeof row.vlans !== "string")) return [];
        prepareQuickSwitch(spec);
        return [{ name: item.name, spec }];
      } catch { return []; }
    });
  } catch { return []; }
}
export function loadQuickSwitchPresets() {
  try { return readQuickSwitchPresets(localStorage.getItem(presetKey)); } catch { return []; }
}
export function saveQuickSwitchPresets(presets: SavedQuickSwitch[]) {
  localStorage.setItem(presetKey, JSON.stringify(presets.slice(0, 30)));
}
