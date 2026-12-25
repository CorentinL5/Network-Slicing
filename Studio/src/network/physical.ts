import type { Topology } from "./projects.ts";

export type Medium = "copper" | "fiber" | "dac";
export interface Rack {
  id: string;
  name: string;
  sizeU: number;
  siteId?: string;
}
export interface Placement {
  nodeId: string;
  rackId: string;
  bottomU: number;
  heightU: number;
}
export interface PortProfile {
  nodeId: string;
  port: string;
  media: Medium[];
  poeMaxWatts?: number;
  drawWatts?: number;
}
export interface Cable {
  edgeId: string;
  medium: Medium;
}
export interface PowerBudget {
  nodeId: string;
  watts: number;
}
export interface RackAsset {
  id: string;
  rackId: string;
  name: string;
  kind: "patch-panel" | "ups" | "shelf" | "cable-management";
  bottomU: number;
  heightU: number;
}
export interface PhysicalPlan {
  racks: Rack[];
  placements: Placement[];
  ports: PortProfile[];
  cables: Cable[];
  power: PowerBudget[];
  assets?: RackAsset[];
}
export const emptyPhysical = (): PhysicalPlan => ({
  racks: [],
  placements: [],
  ports: [],
  cables: [],
  power: [],
});
export const media: Medium[] = ["copper", "fiber", "dac"];

function obj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function exact(v: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(v).every((key) => keys.includes(key));
}
function str(v: unknown): v is string {
  return typeof v === "string" && v.length > 0 && v.length <= 512;
}
function int(v: unknown, min: number, max: number): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
}
function list(
  v: unknown,
  max: number,
  check: (item: unknown) => boolean,
): v is unknown[] {
  return Array.isArray(v) && v.length <= max && v.every(check);
}
function optional(v: unknown, check: (item: unknown) => boolean): boolean {
  return v === undefined || check(v);
}
function watts(v: unknown): boolean {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100000;
}
function unique<T>(items: T[], key: (item: T) => string): boolean {
  return new Set(items.map(key)).size === items.length;
}
export function validPhysical(
  v: unknown,
  topology: Topology,
): v is PhysicalPlan {
  if (
    !obj(v) ||
    !exact(v, ["racks", "placements", "ports", "cables", "power", "assets"]) ||
    !list(
      v.racks,
      1500,
      (r) =>
        obj(r) &&
        exact(r, ["id", "name", "sizeU", "siteId"]) &&
        str(r.id) &&
        str(r.name) &&
        int(r.sizeU, 6, 48) &&
        optional(r.siteId, str),
    ) ||
    !list(
      v.placements,
      1500,
      (p) =>
        obj(p) &&
        exact(p, ["nodeId", "rackId", "bottomU", "heightU"]) &&
        str(p.nodeId) &&
        str(p.rackId) &&
        int(p.bottomU, 1, 48) &&
        int(p.heightU, 1, 48),
    ) ||
    !list(
      v.ports,
      10000,
      (p) =>
        obj(p) &&
        exact(p, ["nodeId", "port", "media", "poeMaxWatts", "drawWatts"]) &&
        str(p.nodeId) &&
        str(p.port) &&
        list(p.media, 3, (m) => media.includes(m as Medium)) &&
        p.media.length > 0 &&
        new Set(p.media).size === p.media.length &&
        optional(p.poeMaxWatts, watts) &&
        optional(p.drawWatts, watts),
    ) ||
    !list(
      v.cables,
      3000,
      (c) =>
        obj(c) &&
        exact(c, ["edgeId", "medium"]) &&
        str(c.edgeId) &&
        media.includes(c.medium as Medium),
    ) ||
    !list(
      v.power,
      1500,
      (p) =>
        obj(p) &&
        exact(p, ["nodeId", "watts"]) &&
        str(p.nodeId) &&
        watts(p.watts),
    ) ||
    !optional(v.assets, (assets) =>
      list(
        assets,
        1500,
        (a) =>
          obj(a) &&
          exact(a, ["id", "rackId", "name", "kind", "bottomU", "heightU"]) &&
          str(a.id) &&
          str(a.rackId) &&
          str(a.name) &&
          ["patch-panel", "ups", "shelf", "cable-management"].includes(
            String(a.kind),
          ) &&
          int(a.bottomU, 1, 48) &&
          int(a.heightU, 1, 48),
      ),
    )
  )
    return false;
  const p = v as unknown as PhysicalPlan;
  const nodes = new Map(topology.nodes.map((n) => [n.id, n]));
  const sites = new Set((topology.sites ?? []).map((s) => s.id));
  const edges = new Set(topology.edges.map((e) => e.id));
  const racks = new Map(p.racks.map((r) => [r.id, r]));
  const ports = new Map(
    topology.nodes.map((n) => [
      n.id,
      new Set(n.data.ports.map((port) => port.name)),
    ]),
  );
  return (
    unique(p.racks, (r) => r.id) &&
    unique(p.placements, (x) => x.nodeId) &&
    unique(p.ports, (x) => JSON.stringify([x.nodeId, x.port])) &&
    unique(p.cables, (x) => x.edgeId) &&
    unique(p.power, (x) => x.nodeId) &&
    p.racks.every((r) => !r.siteId || sites.has(r.siteId)) &&
    p.placements.every((x) => {
      const rack = racks.get(x.rackId),
        node = nodes.get(x.nodeId);
      return !!rack && !!node && rack.siteId === node.data.siteId;
    }) &&
    p.ports.every((x) => ports.get(x.nodeId)?.has(x.port)) &&
    p.cables.every((x) => edges.has(x.edgeId)) &&
    p.power.every((x) => nodes.has(x.nodeId)) &&
    unique(p.assets ?? [], (a) => a.id) &&
    (p.assets ?? []).every((a) => racks.has(a.rackId))
  );
}

/** Remove references invalidated by topology edits. Preserve all remaining physical data. */
export function prunePhysical(topology: Topology): Topology {
  const p = topology.physical;
  if (!p) return topology;
  const nodes = new Map(topology.nodes.map((n) => [n.id, n]));
  const sites = new Set((topology.sites ?? []).map((s) => s.id));
  const edges = new Set(topology.edges.map((e) => e.id));
  const racks = p.racks.filter((r) => !r.siteId || sites.has(r.siteId));
  const byRack = new Map(racks.map((r) => [r.id, r]));
  return {
    ...topology,
    physical: {
      racks,
      placements: p.placements.filter((x) => {
        const rack = byRack.get(x.rackId),
          node = nodes.get(x.nodeId);
        return !!rack && !!node && rack.siteId === node.data.siteId;
      }),
      ports: p.ports.filter((x) =>
        nodes.get(x.nodeId)?.data.ports.some((port) => port.name === x.port),
      ),
      cables: p.cables.filter((x) => edges.has(x.edgeId)),
      power: p.power.filter((x) => nodes.has(x.nodeId)),
      ...(p.assets
        ? { assets: p.assets.filter((a) => byRack.has(a.rackId)) }
        : {}),
    },
  };
}

export interface PhysicalIssue {
  code: string;
  message: string;
}
export interface RackSummary {
  id: string;
  name: string;
  sizeU: number;
  usedU: number;
}
export interface PowerSummary {
  nodeId: string;
  budget: number | null;
  knownDraw: number;
  complete: boolean;
}
export interface PhysicalSummary {
  racks: RackSummary[];
  power: PowerSummary[];
  issues: PhysicalIssue[];
  uncabledEdges: number;
}
/** Summarize declared physical data only. Missing specifications remain unknown. */
export function summarizePhysical(topology: Topology): PhysicalSummary {
  const p = topology.physical ?? emptyPhysical();
  const issues: PhysicalIssue[] = [];
  const issue = (code: string, message: string) => {
    if (issues.length < 500) issues.push({ code, message });
  };
  const nodes = new Map(topology.nodes.map((n) => [n.id, n]));
  const label = (id: string) => nodes.get(id)?.data.hostname ?? id;
  const racks = p.racks.map((r) => {
    const units = new Set<number>();
    const occupants = [
      ...p.placements
        .filter((x) => x.rackId === r.id)
        .map((x) => ({ ...x, name: label(x.nodeId) })),
      ...(p.assets ?? []).filter((a) => a.rackId === r.id),
    ];
    for (const x of occupants) {
      if (x.bottomU + x.heightU - 1 > r.sizeU)
        issue("rack-bounds", `${x.name} dépasse ${r.name}.`);
      let overlap = false;
      for (let u = x.bottomU; u < x.bottomU + x.heightU; u++) {
        if (units.has(u)) overlap = true;
        if (u <= r.sizeU) units.add(u);
      }
      if (overlap)
        issue(
          "rack-overlap",
          `${x.name} chevauche un équipement dans ${r.name}.`,
        );
    }
    return { id: r.id, name: r.name, sizeU: r.sizeU, usedU: units.size };
  });
  const profiles = new Map(
    p.ports.map((x) => [JSON.stringify([x.nodeId, x.port]), x]),
  );
  const cables = new Map(p.cables.map((x) => [x.edgeId, x]));
  const budgets = new Map(p.power.map((x) => [x.nodeId, x.watts]));
  const power = new Map<string, PowerSummary>();
  const getPower = (id: string) => {
    let entry = power.get(id);
    if (!entry) {
      entry = {
        nodeId: id,
        budget: budgets.get(id) ?? null,
        knownDraw: 0,
        complete: true,
      };
      power.set(id, entry);
    }
    return entry;
  };
  let uncabledEdges = 0;
  for (const edge of topology.edges) {
    const cable = cables.get(edge.id);
    if (!cable) {
      uncabledEdges++;
      continue;
    }
    const a = profiles.get(JSON.stringify([edge.source, edge.sourceHandle]));
    const b = profiles.get(JSON.stringify([edge.target, edge.targetHandle]));
    if (!a || !b)
      issue(
        "port-unknown",
        `Caractéristiques de port inconnues pour ${edge.id}.`,
      );
    if (
      (a && !a.media.includes(cable.medium)) ||
      (b && !b.media.includes(cable.medium))
    ) {
      issue("medium", `Support incompatible pour ${edge.id}.`);
    }
    for (const [source, sink, sourceId] of [
      [a, b, edge.source],
      [b, a, edge.target],
    ] as const) {
      if (
        sink?.drawWatts !== undefined &&
        sink.drawWatts > 0 &&
        source?.poeMaxWatts === undefined
      ) {
        getPower(sourceId).complete = false;
        issue(
          "poe-source-unknown",
          `Capacité PoE inconnue pour ${label(sourceId)}.`,
        );
      }
      if (source?.poeMaxWatts === undefined) continue;
      const entry = getPower(sourceId);
      if (sink?.drawWatts === undefined) {
        entry.complete = false;
        issue("poe-unknown", `Consommation PoE inconnue pour ${edge.id}.`);
      } else {
        entry.knownDraw += sink.drawWatts;
        if (sink.drawWatts > source.poeMaxWatts)
          issue("poe-port", `Limite PoE dépassée sur ${label(sourceId)}.`);
      }
    }
  }
  for (const [id] of budgets) getPower(id);
  for (const entry of power.values()) {
    if (entry.budget === null) {
      entry.complete = false;
      issue(
        "poe-budget-unknown",
        `Budget PoE inconnu pour ${label(entry.nodeId)}.`,
      );
    } else if (entry.knownDraw > entry.budget) {
      issue("poe-budget", `Budget PoE dépassé pour ${label(entry.nodeId)}.`);
    }
  }
  return { racks, power: [...power.values()], issues, uncabledEdges };
}
