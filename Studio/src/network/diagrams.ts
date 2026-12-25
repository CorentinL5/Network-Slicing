import { siteFor, sitesOf } from "./audit.ts";
import type { Device, Port } from "./model.ts";
import type { Project } from "./projects.ts";

export type DiagramView = "physical" | "switching" | "routing";
export const diagramTitles: Record<DiagramView, string> = {
  physical: "Physical / L1",
  switching: "Switching / L2",
  routing: "Routing / L3",
};

const kindOrder: Record<Device["kind"], number> = {
  router: 0, firewall: 0, switch: 1, server: 2, nas: 2, ap: 3, pc: 4,
};
const kindColor: Record<Device["kind"], string> = {
  router: "#2563a6", firewall: "#b45138", switch: "#495fa0",
  server: "#387459", nas: "#387459", ap: "#975da8", pc: "#4b7282",
};
const cardWidth = 250, cardHeight = 108, gapX = 44, gapY = 54;

export interface DiagramNode {
  id: string;
  hostname: string;
  model: string;
  kind: Device["kind"];
  detail: string;
  x: number;
  y: number;
}
export interface DiagramLink {
  number: number;
  source: DiagramNode;
  target: DiagramNode;
  detail: string;
  logical: boolean;
}
export interface DiagramGroup { name: string; x: number; y: number; width: number; height: number }
export interface Diagram {
  title: string;
  width: number;
  height: number;
  graphHeight: number;
  nodes: DiagramNode[];
  links: DiagramLink[];
  groups: DiagramGroup[];
}

function compact(value: string, limit: number) {
  return value.length > limit ? value.slice(0, limit - 1) + "…" : value;
}
function portLabel(port: Port | undefined, view: DiagramView) {
  if (!port) return "Port ?";
  if (view === "switching")
    return port.mode === "trunk" ? `trunk [${port.allowedVlans}]` :
      port.mode === "access" ? `VLAN ${port.vlan}` : "routed";
  if (view === "routing") {
    const addresses = [port.address ? `${port.address}/${port.prefix}` : "", port.ipv6 ?? "",
      ...(port.subinterfaces ?? []).filter((sub) => sub.enabled && sub.address).map((sub) => `${sub.address}/${sub.prefix}`)].filter(Boolean);
    return addresses.join(", ") || (port.dhcp ? "DHCP" : "L2");
  }
  return port.name;
}

export function buildDiagram(project: Project, view: DiagramView, onlySite?: string): Diagram {
  const { topology } = project;
  const sites = sitesOf(topology).filter((site) => !onlySite || site.id === onlySite);
  const groups: DiagramGroup[] = [], nodes: DiagramNode[] = [];
  const devices = new Map(topology.nodes.map((node) => [node.id, node.data]));
  const placements = new Map(topology.physical?.placements.map((placement) => [placement.nodeId, placement]) ?? []);
  const racks = new Map(topology.physical?.racks.map((rack) => [rack.id, rack.name]) ?? []);
  const cables = new Map(topology.physical?.cables.map((cable) => [cable.edgeId, cable.medium]) ?? []);
  const columns = 4;
  const width = columns * cardWidth + (columns + 1) * gapX;
  let rowY = 90;
  for (const site of sites) {
    const siteNodes = topology.nodes.filter((node) => siteFor(topology, node.data).id === site.id)
      .sort((a, b) => kindOrder[a.data.kind] - kindOrder[b.data.kind] || a.data.hostname.localeCompare(b.data.hostname));
    if (!siteNodes.length) continue;
    const rows = Math.ceil(siteNodes.length / columns);
    const height = 50 + rows * (cardHeight + gapY);
    groups.push({ name: site.name, x: 16, y: rowY, width: width - 32, height });
    siteNodes.forEach(({ id, data }, index) => {
      const placement = placements.get(id);
      const detail = view === "physical"
        ? placement ? `${racks.get(placement.rackId) ?? "Rack"} · U${placement.bottomU}` : `${data.ports.length} interfaces`
        : view === "switching"
          ? [data.vlans.length ? `VLAN ${data.vlans.map((vlan) => vlan.id).join(", ")}` : "", ...(data.ssids ?? []).map((ssid) => ssid.name)].filter(Boolean).join(" · ") || "L2"
          : data.ports.filter((port) => port.enabled).flatMap((port) => [
              port.address ? `${port.address}/${port.prefix}` : "",
              port.ipv6 ?? "", ...(port.subinterfaces ?? []).filter((sub) => sub.enabled && sub.address).map((sub) => `${sub.address}/${sub.prefix}`),
            ]).filter(Boolean).join(" · ") || (data.ports.some((port) => port.dhcp) ? "DHCP" : "—");
      nodes.push({
        id, hostname: data.hostname, model: data.model || data.vendor,
        kind: data.kind, detail, x: gapX + index % columns * (cardWidth + gapX),
        y: rowY + 48 + Math.floor(index / columns) * (cardHeight + gapY),
      });
    });
    rowY += height + 24;
  }
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const links: DiagramLink[] = [];
  for (const edge of topology.edges) {
    const source = byId.get(edge.source), target = byId.get(edge.target);
    if (!source || !target) continue;
    const a = devices.get(edge.source)?.ports.find((port) => port.name === edge.sourceHandle);
    const b = devices.get(edge.target)?.ports.find((port) => port.name === edge.targetHandle);
    const detail = `${source.hostname} ${portLabel(a, view)} ↔ ${target.hostname} ${portLabel(b, view)}` +
      (view === "physical" ? ` · ${cables.get(edge.id) ?? "medium ?"}` : "") +
      (!a?.enabled || !b?.enabled ? " · disabled" : "");
    links.push({ number: links.length + 1, source, target, detail, logical: false });
  }
  if (view === "routing")
    for (const edge of topology.siteLinks ?? []) {
      const source = byId.get(edge.source), target = byId.get(edge.target);
      if (source && target)
        links.push({ number: links.length + 1, source, target, detail: `${source.hostname} ↔ ${target.hostname} · ${edge.transport.toUpperCase()} (logical)`, logical: true });
    }
  const graphHeight = Math.max(rowY, 170);
  const height = graphHeight + 68 + links.length * 22;
  return { title: `${project.name} · ${diagramTitles[view]}`, width, height, graphHeight, nodes, links, groups };
}

function escapeXml(value: string) {
  return [...value].filter((char) => char.charCodeAt(0) >= 32 || ["\t", "\r", "\n"].includes(char)).join("")
    .replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[char]!);
}

export function diagramSvg(diagram: Diagram) {
  const text = (value: string, x: number, y: number, color = "#18324f", size = 14, weight = 400) =>
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${color}">${escapeXml(value)}</text>`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${diagram.width}" height="${diagram.height}" viewBox="0 0 ${diagram.width} ${diagram.height}" role="img">`,
    `<title>${escapeXml(diagram.title)}</title>`,
    "<g font-family='system-ui, Arial, sans-serif'>",
    `<rect width="${diagram.width}" height="${diagram.height}" fill="#f3f6fa"/>`,
    text(compact(diagram.title, 90), 30, 42, "#18324f", 27, 700),
    text("Network Studio · Design topology · Numbered links / link register below", 30, 65, "#536d88", 13),
    ...diagram.groups.map((group) =>
      `<rect x="${group.x}" y="${group.y}" width="${group.width}" height="${group.height}" rx="14" fill="#ffffff" stroke="#d5e0ec"/>` +
      text(compact(group.name, 110), group.x + 14, group.y + 28, "#2165ad", 17, 650)),
    ...diagram.links.map((link) => {
      const x1 = link.source.x + cardWidth / 2, y1 = link.source.y + cardHeight / 2;
      const x2 = link.target.x + cardWidth / 2, y2 = link.target.y + cardHeight / 2;
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${link.logical ? "#7a55a0" : "#7c9ab7"}" stroke-width="2.5"${link.logical ? ' stroke-dasharray="7 5"' : ""}/>`;
    }),
    ...diagram.nodes.map((node) =>
      `<rect x="${node.x}" y="${node.y}" width="${cardWidth}" height="${cardHeight}" rx="10" fill="white" stroke="#b8c9da"/>` +
      `<rect x="${node.x}" y="${node.y}" width="7" height="${cardHeight}" rx="3" fill="${kindColor[node.kind]}"/>` +
      text(compact(node.hostname, 25), node.x + 15, node.y + 27, "#18324f", 18, 700) +
      text(compact(node.model, 32), node.x + 15, node.y + 49, "#536d88", 12) +
      text(compact(node.detail, 34), node.x + 15, node.y + 78, "#2165ad", 12)),
    ...diagram.links.map((link) => {
      const x = (link.source.x + link.target.x + cardWidth) / 2;
      const y = (link.source.y + link.target.y + cardHeight) / 2;
      return `<circle cx="${x}" cy="${y}" r="11" fill="white" stroke="#7891ad"/>` +
        `<text x="${x}" y="${y + 4}" text-anchor="middle" font-size="10" fill="#18324f">${link.number}</text>`;
    }),
    text("Link register", 30, diagram.graphHeight + 26, "#18324f", 17, 650),
    ...diagram.links.map((link, index) => text(`#${link.number}  ${compact(link.detail, 175)}`, 30, diagram.graphHeight + 52 + index * 22)),
    "</g></svg>",
  ].join("\n");
}

/** Rasterize only the locally generated SVG. Bound memory consumption on mobile. */
export async function diagramPng(diagram: Diagram): Promise<Blob> {
  const scale = Math.min(2, 4096 / diagram.width, 8192 / diagram.height, Math.sqrt(16_000_000 / (diagram.width * diagram.height)));
  const url = URL.createObjectURL(new Blob([diagramSvg(diagram)], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(diagram.width * scale));
    canvas.height = Math.max(1, Math.round(diagram.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("PNG rendering unavailable.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) =>
      blob ? resolve(blob) : reject(new Error("PNG export failed.")), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}
