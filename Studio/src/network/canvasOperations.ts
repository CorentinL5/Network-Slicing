import { prunePhysical } from "./physical.ts";
import type { Topology } from "./projects.ts";

type Point = { x: number; y: number };

export function snapCanvasPosition(position: Point, grid = 20): Point {
  if (!Number.isFinite(grid) || grid <= 0 || !Number.isFinite(position.x) || !Number.isFinite(position.y))
    throw new Error("Invalid canvas position or grid.");
  return { x: Math.round(position.x / grid) * grid, y: Math.round(position.y / grid) * grid };
}

export function duplicateCanvasSelection(
  topology: Topology, ids: readonly string[], createId: () => string = () => crypto.randomUUID(),
): { topology: Topology; nodeIds: string[] } {
  const selected = new Set(ids);
  const originals = topology.nodes.filter(node => selected.has(node.id));
  if (!originals.length) return { topology, nodeIds: [] };
  const usedIds = new Set([
    ...topology.nodes.map(node => node.id), ...topology.edges.map(edge => edge.id),
    ...(topology.siteLinks ?? []).map(link => link.id),
  ]);
  const freshId = () => {
    for (let attempt = 0; attempt < 100; attempt++) {
      const id = createId();
      if (id && !usedIds.has(id)) { usedIds.add(id); return id; }
    }
    throw new Error("Could not create a unique ID.");
  };
  const hostnames = new Set(topology.nodes.map(node => node.data.hostname.toLowerCase()));
  const freshHostname = (name: string) => {
    for (let index = 1; ; index++) {
      const suffix = index === 1 ? "-copy" : `-copy-${index}`;
      const candidate = name.slice(0, 63 - suffix.length) + suffix;
      if (!hostnames.has(candidate.toLowerCase())) {
        hostnames.add(candidate.toLowerCase());
        return candidate;
      }
    }
  };
  const nodeMap = new Map<string, string>();
  const copies = originals.map(node => {
    const id = freshId();
    nodeMap.set(node.id, id);
    return {
      id, type: node.type, position: { x: node.position.x + 40, y: node.position.y + 40 },
      data: { ...structuredClone(node.data), hostname: freshHostname(node.data.hostname) }, selected: true,
    };
  });
  const originalById = new Map(originals.map(node => [node.id, node]));
  const edgeMap = new Map<string, string>();
  const links = topology.edges.flatMap(edge => {
    const source = nodeMap.get(edge.source), target = nodeMap.get(edge.target);
    const sourceNode = originalById.get(edge.source);
    const targetNode = originalById.get(edge.target);
    if (!source || !target || !edge.sourceHandle || !edge.targetHandle ||
        !sourceNode?.data.ports.some(port => port.name === edge.sourceHandle) ||
        !targetNode?.data.ports.some(port => port.name === edge.targetHandle)) return [];
    const id = freshId();
    edgeMap.set(edge.id, id);
    return [{ ...structuredClone(edge), id, source, target, selected: false }];
  });
  const p = topology.physical;
  const result: Topology = {
    ...topology,
    nodes: [...topology.nodes.map(node => node.selected ? { ...node, selected: false } : node), ...copies],
    edges: [...topology.edges, ...links],
    ...(p ? { physical: {
      ...p,
      ports: [...p.ports, ...p.ports.flatMap(port => {
        const nodeId = nodeMap.get(port.nodeId);
        return nodeId ? [{ ...structuredClone(port), nodeId }] : [];
      })],
      cables: [...p.cables, ...p.cables.flatMap(cable => {
        const edgeId = edgeMap.get(cable.edgeId);
        return edgeId ? [{ ...cable, edgeId }] : [];
      })],
      power: [...p.power, ...p.power.flatMap(budget => {
        const nodeId = nodeMap.get(budget.nodeId);
        return nodeId ? [{ ...budget, nodeId }] : [];
      })],
    } } : {}),
  };
  return { topology: result, nodeIds: copies.map(node => node.id) };
}

export function removeCanvasSelection(topology: Topology, ids: readonly string[]): Topology {
  const removed = new Set(ids);
  return prunePhysical({
    ...topology,
    nodes: topology.nodes.filter(node => !removed.has(node.id)),
    edges: topology.edges.filter(edge => !removed.has(edge.source) && !removed.has(edge.target)),
    ...(topology.siteLinks ? { siteLinks: topology.siteLinks.filter(link =>
      !removed.has(link.source) && !removed.has(link.target)) } : {}),
  });
}

export function alignCanvasSelection(topology: Topology, ids: readonly string[], axis: "left" | "top"): Topology {
  const selected = new Set(ids);
  const nodes = topology.nodes.filter(node => selected.has(node.id));
  if (nodes.length < 2) return topology;
  const coordinate = axis === "left" ? "x" : "y";
  const value = Math.min(...nodes.map(node => node.position[coordinate]));
  return { ...topology, nodes: topology.nodes.map(node => selected.has(node.id)
    ? { ...node, position: { ...node.position, [coordinate]: value } } : node) };
}

export function distributeCanvasSelection(
  topology: Topology, ids: readonly string[], axis: "horizontal" | "vertical",
): Topology {
  const selected = new Set(ids);
  const coordinate = axis === "horizontal" ? "x" : "y";
  const nodes = topology.nodes.filter(node => selected.has(node.id))
    .sort((a, b) => a.position[coordinate] - b.position[coordinate] || a.id.localeCompare(b.id));
  if (nodes.length < 3) return topology;
  const start = nodes[0].position[coordinate];
  const end = nodes[nodes.length - 1].position[coordinate];
  const positions = new Map(nodes.map((node, index) => [node.id, start + (end - start) * index / (nodes.length - 1)]));
  return { ...topology, nodes: topology.nodes.map(node => positions.has(node.id)
    ? { ...node, position: { ...node.position, [coordinate]: positions.get(node.id)! } } : node) };
}
