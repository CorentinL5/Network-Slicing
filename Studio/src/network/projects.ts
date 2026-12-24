import type { Edge, Node } from "@xyflow/react";
import type { Device, DeviceKind } from "./model.ts";
import { ipv4ToNumber } from "./model.ts";

export type NetworkNode = Node<Device, "device">;
export interface PlannedSubnet {
  name: string;
  hosts: number;
  network: string;
  prefix: number;
  first: string;
  last: string;
  broadcast: string;
}
export interface Site {
  id: string;
  name: string;
  network: string;
  prefix: number;
}
export interface SiteLink {
  id: string;
  source: string;
  target: string;
  transport: "wan" | "internet" | "vpn";
}
export type Topology = {
  nodes: NetworkNode[];
  edges: Edge[];
  plan?: PlannedSubnet[];
  sites?: Site[];
  siteLinks?: SiteLink[];
};
export type Project = { id: string; name: string; topology: Topology };
export type ProjectStore = {
  version: 3;
  activeProjectId: string;
  projects: Project[];
};
export type History<T> = { past: T[]; present: T; future: T[] };

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function text(value: unknown): value is string {
  return typeof value === "string";
}
function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}
function integer(value: unknown, min: number, max: number): value is number {
  return (
    finite(value) && Number.isInteger(value) && value >= min && value <= max
  );
}
function fail(): never {
  throw new Error("Projet JSON invalide ou version non prise en charge.");
}
function withoutSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutSecrets);
  if (!record(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(
        ([key]) =>
          !/^(?:password|passwd|secret|sharedSecret|preSharedKey|psk|community|token|credential|apiKey|privateKey)$/i.test(
            key,
          ),
      )
      .map(([key, item]) => [key, withoutSecrets(item)]),
  );
}

const kinds: DeviceKind[] = [
  "switch",
  "router",
  "pc",
  "firewall",
  "ap",
  "server",
  "nas",
];

function validAddress(value: unknown): boolean {
  return record(value) && text(value.address) && integer(value.prefix, 0, 32);
}
function optional(value: unknown, check: (item: unknown) => boolean): boolean {
  return value === undefined || check(value);
}
function listOf(value: unknown, check: (item: unknown) => boolean): boolean {
  return Array.isArray(value) && value.every(check);
}
function validPortSettings(port: Record<string, unknown>): boolean {
  return (
    optional(port.gateway, text) &&
    optional(port.dhcp, (item) => typeof item === "boolean") &&
    optional(port.ipv6, text) &&
    optional(port.ospfArea, (item) => integer(item, 0, 4294967295)) &&
    optional(port.natRole, (item) => item === "inside" || item === "outside") &&
    optional(port.aclIn, text) &&
    optional(port.portfast, (item) => typeof item === "boolean") &&
    optional(port.zone, (item) =>
      ["lan", "wan", "dmz", "management"].includes(String(item)),
    ) &&
    optional(port.dhcpRelay, text) &&
    optional(port.nativeVlan, (item) => integer(item, 1, 4094)) &&
    optional(port.subinterfaces, (item) =>
      listOf(
        item,
        (sub) =>
          record(sub) &&
          validAddress(sub) &&
          integer(sub.vlan, 1, 4094) &&
          typeof sub.enabled === "boolean",
      ),
    )
  );
}
function validDeviceSettings(device: Record<string, unknown>): boolean {
  return (
    optional(device.model, text) &&
    optional(device.siteId, text) &&
    optional(device.firmware, text) &&
    optional(device.cpe, text) &&
    optional(
      device.management,
      (item) => record(item) && validAddress(item) && text(item.gateway),
    ) &&
    optional(device.services, validServices) &&
    optional(device.firewall, validFirewall) &&
    optional(
      device.bgp,
      (item) =>
        record(item) &&
        integer(item.asn, 1, 4294967295) &&
        listOf(
          item.neighbors,
          (n) => record(n) && text(n.address) && integer(n.asn, 1, 4294967295),
        ) &&
        listOf(item.networks, validAddress),
    ) &&
    optional(device.vrrp, (item) =>
      listOf(
        item,
        (v) =>
          record(v) &&
          text(v.interface) &&
          integer(v.group, 1, 255) &&
          text(v.virtualIp) &&
          integer(v.priority, 1, 254),
      ),
    ) &&
    optional(device.ssids, (item) =>
      listOf(
        item,
        (ssid) =>
          record(ssid) &&
          text(ssid.name) &&
          integer(ssid.vlan, 1, 4094) &&
          optional(ssid.security, (v) =>
            [
              "wpa2-personal",
              "wpa3-personal",
              "wpa2-enterprise",
              "wpa3-enterprise",
            ].includes(String(v)),
          ) &&
          optional(ssid.guest, (v) => typeof v === "boolean") &&
          optional(ssid.radius, text),
      ),
    ) &&
    optional(device.routes, (item) =>
      listOf(
        item,
        (route) =>
          record(route) &&
          text(route.network) &&
          integer(route.prefix, 0, 32) &&
          text(route.nextHop),
      ),
    ) &&
    optional(device.dhcpPools, (item) =>
      listOf(
        item,
        (pool) =>
          record(pool) &&
          validAddress(pool) &&
          text(pool.name) &&
          text(pool.gateway) &&
          text(pool.first) &&
          text(pool.last) &&
          text(pool.dns),
      ),
    ) &&
    optional(
      device.ospf,
      (item) =>
        record(item) && integer(item.process, 1, 65535) && text(item.routerId),
    ) &&
    optional(device.acls, (item) =>
      listOf(
        item,
        (acl) =>
          record(acl) &&
          text(acl.name) &&
          listOf(
            acl.rules,
            (rule) =>
              record(rule) &&
              (rule.action === "permit" || rule.action === "deny") &&
              (rule.protocol === "ip" || rule.protocol === "icmp") &&
              validAddress(rule.source) &&
              validAddress(rule.destination),
          ),
      ),
    ) &&
    optional(
      device.nat,
      (item) =>
        record(item) &&
        text(item.network) &&
        integer(item.prefix, 0, 32) &&
        text(item.outside),
    ) &&
    optional(device.stp, (item) => item === "rapid-pvst" || item === "pvst") &&
    optional(device.bundles, (item) =>
      listOf(
        item,
        (bundle) =>
          record(bundle) &&
          integer(bundle.id, 1, 65535) &&
          listOf(bundle.ports, text),
      ),
    )
  );
}

function validServices(value: unknown): boolean {
  return (
    record(value) &&
    optional(value.os, (item) =>
      ["windows2022", "windows2025", "linux"].includes(String(item)),
    ) &&
    optional(value.dhcp, (item) => typeof item === "boolean") &&
    optional(
      value.dns,
      (item) =>
        record(item) &&
        text(item.zone) &&
        listOf(item.forwarders, text) &&
        listOf(
          item.records,
          (r) => record(r) && text(r.name) && text(r.address),
        ),
    ) &&
    optional(
      value.ad,
      (item) => record(item) && text(item.domain) && text(item.netbios),
    ) &&
    optional(
      value.radius,
      (item) =>
        record(item) &&
        text(item.group) &&
        listOf(
          item.clients,
          (c) => record(c) && text(c.name) && text(c.address),
        ),
    ) &&
    optional(value.ntp, (item) => record(item) && listOf(item.servers, text)) &&
    optional(
      value.snmp,
      (item) => record(item) && text(item.manager) && text(item.username),
    ) &&
    optional(value.syslog, (item) => record(item) && text(item.destination))
  );
}
function validFirewall(value: unknown): boolean {
  return (
    record(value) &&
    listOf(
      value.objects,
      (item) => record(item) && text(item.name) && validAddress(item),
    ) &&
    listOf(
      value.policies,
      (item) =>
        record(item) &&
        text(item.name) &&
        text(item.from) &&
        text(item.to) &&
        text(item.source) &&
        text(item.destination) &&
        listOf(item.services, text) &&
        (item.action === "accept" || item.action === "deny") &&
        typeof item.nat === "boolean",
    ) &&
    listOf(
      value.vips,
      (item) =>
        record(item) &&
        text(item.name) &&
        text(item.externalIp) &&
        text(item.mappedIp) &&
        text(item.interface) &&
        integer(item.externalPort, 1, 65535) &&
        integer(item.mappedPort, 1, 65535) &&
        (item.protocol === "tcp" || item.protocol === "udp"),
    ) &&
    listOf(
      value.vpn,
      (item) =>
        record(item) &&
        text(item.name) &&
        text(item.interface) &&
        text(item.remoteGateway) &&
        text(item.localNetwork) &&
        integer(item.localPrefix, 0, 32) &&
        text(item.remoteNetwork) &&
        integer(item.remotePrefix, 0, 32),
    ) &&
    listOf(
      value.relays,
      (item) => record(item) && text(item.interface) && text(item.server),
    )
  );
}

function readDevice(value: unknown): Device {
  if (
    !record(value) ||
    !text(value.vendor) ||
    !value.vendor ||
    !text(value.kind) ||
    !kinds.includes(value.kind as DeviceKind) ||
    !text(value.hostname) ||
    !Array.isArray(value.vlans) ||
    !Array.isArray(value.ports) ||
    !validDeviceSettings(value)
  )
    fail();
  const vlans = value.vlans.map((vlan: unknown) => {
    if (!record(vlan) || !integer(vlan.id, 1, 4094) || !text(vlan.name)) fail();
    return { ...vlan, id: vlan.id, name: vlan.name };
  });
  const ports = value.ports.map((port: unknown) => {
    if (
      !record(port) ||
      !text(port.name) ||
      !port.name ||
      !["access", "trunk", "routed"].includes(String(port.mode)) ||
      !integer(port.vlan, 1, 4094) ||
      !text(port.allowedVlans) ||
      !text(port.address) ||
      !integer(port.prefix, 0, 32) ||
      typeof port.enabled !== "boolean" ||
      !validPortSettings(port)
    )
      fail();
    return {
      ...port,
      name: port.name,
      mode: port.mode as "access" | "trunk" | "routed",
      vlan: port.vlan,
      allowedVlans: port.allowedVlans,
      address: port.address,
      prefix: port.prefix,
      enabled: port.enabled,
    };
  });
  if (
    new Set(ports.map((port) => port.name)).size !== ports.length ||
    new Set(vlans.map((vlan) => vlan.id)).size !== vlans.length
  )
    fail();
  // Preserve vendor-specific and optional network settings across exports.
  return withoutSecrets({
    ...value,
    vendor: value.vendor,
    kind: value.kind as DeviceKind,
    hostname: value.hostname,
    vlans,
    ports,
  }) as Device;
}

export function readTopology(value: unknown): Topology {
  if (
    !record(value) ||
    !Array.isArray(value.nodes) ||
    !Array.isArray(value.edges)
  )
    fail();
  const nodes: NetworkNode[] = value.nodes.map((node: unknown) => {
    if (
      !record(node) ||
      !text(node.id) ||
      !node.id ||
      !record(node.position) ||
      !finite(node.position.x) ||
      !finite(node.position.y) ||
      (node.type !== undefined && node.type !== "device")
    )
      fail();
    return {
      id: node.id,
      type: "device",
      position: { x: node.position.x, y: node.position.y },
      data: readDevice(node.data),
    };
  });
  const byId = new Map(nodes.map((node) => [node.id, node]));
  if (byId.size !== nodes.length) fail();
  const occupied = new Set<string>();
  const edgeIds = new Set<string>();
  const edges: Edge[] = value.edges.map((edge: unknown) => {
    if (
      !record(edge) ||
      !text(edge.id) ||
      !edge.id ||
      edgeIds.has(edge.id) ||
      !text(edge.source) ||
      !text(edge.target) ||
      edge.source === edge.target ||
      !text(edge.sourceHandle) ||
      !text(edge.targetHandle)
    )
      fail();
    for (const [id, handle] of [
      [edge.source, edge.sourceHandle],
      [edge.target, edge.targetHandle],
    ]) {
      if (!byId.get(id)?.data.ports.some((port) => port.name === handle))
        fail();
      const key = JSON.stringify([id, handle]);
      if (occupied.has(key)) fail();
      occupied.add(key);
    }
    edgeIds.add(edge.id);
    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      sourceHandle: edge.sourceHandle,
      targetHandle: edge.targetHandle,
    };
  });
  if (
    value.plan !== undefined &&
    !listOf(
      value.plan,
      (item) =>
        record(item) &&
        text(item.name) &&
        integer(item.hosts, 1, 4294967294) &&
        text(item.network) &&
        integer(item.prefix, 0, 32) &&
        text(item.first) &&
        text(item.last) &&
        text(item.broadcast),
    )
  )
    fail();
  if (value.plan) {
    const subnets = (value.plan as PlannedSubnet[])
      .map((item) => {
        const start = ipv4ToNumber(item.network),
          size = 2 ** (32 - item.prefix);
        if (
          item.prefix > 30 ||
          start % size !== 0 ||
          item.hosts > size - 2 ||
          ipv4ToNumber(item.first) !== start + 1 ||
          ipv4ToNumber(item.last) !== start + size - 2 ||
          ipv4ToNumber(item.broadcast) !== start + size - 1
        )
          fail();
        return { start, end: start + size };
      })
      .sort((a, b) => a.start - b.start);
    if (
      subnets.some(
        (item, index) => index > 0 && item.start < subnets[index - 1].end,
      )
    )
      fail();
  }
  return {
    nodes,
    edges,
    ...(value.plan ? { plan: value.plan as PlannedSubnet[] } : {}),
    ...readSites(value, nodes),
  };
}

function readSites(
  value: Record<string, unknown>,
  nodes: NetworkNode[],
): Pick<Topology, "sites" | "siteLinks"> {
  if (value.sites === undefined && value.siteLinks === undefined) return {};
  if (
    !listOf(
      value.sites,
      (item) =>
        record(item) &&
        text(item.id) &&
        !!item.id &&
        text(item.name) &&
        !!item.name.trim() &&
        text(item.network) &&
        integer(item.prefix, 0, 32),
    )
  )
    fail();
  const sites = value.sites as Site[];
  const ids = new Set(sites.map((s) => s.id));
  if (
    ids.size !== sites.length ||
    !ids.size ||
    nodes.some((n) => n.data.siteId && !ids.has(n.data.siteId))
  )
    fail();
  const links = value.siteLinks ?? [];
  if (
    !listOf(
      links,
      (item) =>
        record(item) &&
        text(item.id) &&
        text(item.source) &&
        text(item.target) &&
        item.source !== item.target &&
        ["wan", "internet", "vpn"].includes(String(item.transport)) &&
        nodes.some((n) => n.id === item.source) &&
        nodes.some((n) => n.id === item.target),
    )
  )
    fail();
  const siteLinks = links as SiteLink[];
  if (new Set(siteLinks.map((l) => l.id)).size !== siteLinks.length) fail();
  return { sites, siteLinks };
}

/** Remove React Flow's transient selection and measurement state before saving. */
export function snapshotTopology(topology: Topology): Topology {
  return {
    ...(topology.plan ? { plan: topology.plan } : {}),
    ...(topology.sites
      ? { sites: topology.sites, siteLinks: topology.siteLinks ?? [] }
      : {}),
    nodes: topology.nodes.map(({ id, type, position, data }) => ({
      id,
      type,
      position: { ...position },
      data: withoutSecrets(data) as Device,
    })),
    edges: topology.edges.map(
      ({ id, source, target, sourceHandle, targetHandle }) => ({
        id,
        source,
        target,
        sourceHandle,
        targetHandle,
      }),
    ),
  };
}

export function createProjectStore(
  topology: Topology,
  name = "Projet 1",
  id = "project-1",
): ProjectStore {
  return {
    version: 3,
    activeProjectId: id,
    projects: [{ id, name, topology: snapshotTopology(topology) }],
  };
}

export function loadProjectStore(
  storageText: string | null,
  legacyText: string | null,
  fallback: Topology,
): ProjectStore {
  if (storageText) {
    try {
      const value: unknown = JSON.parse(storageText);
      if (
        !record(value) ||
        (value.version !== 2 && value.version !== 3) ||
        !text(value.activeProjectId) ||
        !Array.isArray(value.projects) ||
        !value.projects.length
      )
        fail();
      const projects: Project[] = value.projects.map((project: unknown) => {
        if (
          !record(project) ||
          !text(project.id) ||
          !project.id ||
          !text(project.name) ||
          !project.name.trim()
        )
          fail();
        return {
          id: project.id,
          name: project.name,
          topology: readTopology(project.topology),
        };
      });
      if (
        new Set(projects.map((project) => project.id)).size !==
          projects.length ||
        !projects.some((project) => project.id === value.activeProjectId)
      )
        fail();
      return { version: 3, activeProjectId: value.activeProjectId, projects };
    } catch {
      /* Try the previous local format before using the example. */
    }
  }
  if (legacyText) {
    try {
      return createProjectStore(readTopology(JSON.parse(legacyText)));
    } catch {
      /* Use the example if the legacy data is invalid. */
    }
  }
  return createProjectStore(fallback);
}

export function serializeProjectStore(store: ProjectStore): string {
  return JSON.stringify({
    ...store,
    projects: store.projects.map((project) => ({
      ...project,
      topology: snapshotTopology(project.topology),
    })),
  });
}

export function exportProject(project: Project): string {
  return JSON.stringify(
    {
      version: 3,
      project: { ...project, topology: snapshotTopology(project.topology) },
    },
    null,
    2,
  );
}

export function importProject(source: string): Project {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    return fail();
  }
  if (!record(value)) return fail();
  if (value.version !== undefined && value.version !== 2 && value.version !== 3)
    return fail();
  // The first studio version exported the topology directly.
  if (
    value.version === undefined &&
    Array.isArray(value.nodes) &&
    Array.isArray(value.edges)
  ) {
    return {
      id: "imported-project",
      name: "Projet importé",
      topology: readTopology(value),
    };
  }
  const project =
    value.version === 2 || value.version === 3 ? value.project : value;
  if (
    !record(project) ||
    !text(project.id) ||
    !project.id ||
    !text(project.name) ||
    !project.name.trim()
  )
    return fail();
  return {
    id: project.id,
    name: project.name.trim(),
    topology: readTopology(project.topology),
  };
}

/** Import as a separate project when an ID already exists. */
export function addProject(
  store: ProjectStore,
  project: Project,
): ProjectStore {
  let id = project.id;
  let suffix = 2;
  while (store.projects.some((existing) => existing.id === id))
    id = `${project.id}-${suffix++}`;
  return {
    ...store,
    activeProjectId: id,
    projects: [...store.projects, { ...project, id }],
  };
}

/** Place each connected component in left-to-right breadth-first columns. */
export function layoutTopology(topology: Topology): Topology {
  const adjacency = new Map(
    topology.nodes.map((node) => [node.id, [] as string[]]),
  );
  for (const edge of topology.edges) {
    adjacency.get(edge.source)?.push(edge.target);
    adjacency.get(edge.target)?.push(edge.source);
  }
  const positions = new Map<string, { x: number; y: number }>();
  const columnWidth = Math.max(
    270,
    ...topology.nodes.map((node) => node.data.ports.length * 18 + 80),
  );
  let rowOffset = 0;
  const roots = [...topology.nodes].sort((a, b) => {
    const rank = (node: NetworkNode) =>
      node.data.kind === "router" ? 0 : node.data.kind === "switch" ? 1 : 2;
    return rank(a) - rank(b);
  });
  for (const root of roots) {
    if (positions.has(root.id)) continue;
    const queue = [{ id: root.id, depth: 0 }];
    const visited = new Set([root.id]);
    const rows = new Map<number, number>();
    for (let index = 0; index < queue.length; index++) {
      const { id, depth } = queue[index];
      const row = rows.get(depth) ?? 0;
      positions.set(id, { x: depth * columnWidth, y: (rowOffset + row) * 170 });
      rows.set(depth, row + 1);
      for (const neighbor of adjacency.get(id) ?? []) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          queue.push({ id: neighbor, depth: depth + 1 });
        }
      }
    }
    rowOffset += Math.max(...rows.values(), 1) + 1;
  }
  return {
    ...topology,
    ...(topology.plan ? { plan: topology.plan } : {}),
    nodes: topology.nodes.map((node) => ({
      ...node,
      position: positions.get(node.id) ?? node.position,
    })),
  };
}

export function createHistory<T>(present: T): History<T> {
  return { past: [], present, future: [] };
}
export function recordHistory<T>(history: History<T>, present: T): History<T> {
  if (JSON.stringify(history.present) === JSON.stringify(present))
    return history;
  return {
    past: [...history.past, history.present].slice(-50),
    present,
    future: [],
  };
}
export function undoHistory<T>(history: History<T>): History<T> {
  if (!history.past.length) return history;
  return {
    past: history.past.slice(0, -1),
    present: history.past[history.past.length - 1],
    future: [history.present, ...history.future],
  };
}
export function redoHistory<T>(history: History<T>): History<T> {
  if (!history.future.length) return history;
  return {
    past: [...history.past, history.present],
    present: history.future[0],
    future: history.future.slice(1),
  };
}
