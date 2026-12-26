import { readDossierDetails, type DossierDetails } from "./dossierDetails.ts";
import type { Edge, Node } from "@xyflow/react";
import type { Device, DeviceKind } from "./model.ts";
import { ipv4ToNumber } from "./model.ts";
import { validPhysical, type PhysicalPlan } from "./physical.ts";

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
export interface FlowTest {
  id: string;
  name: string;
  source: string;
  target: string;
  protocol: "icmp" | "tcp" | "udp";
  sourcePort: number;
  destinationPort: number;
  expected: "reachable" | "blocked";
  failureEdge?: string;
}
export type Topology = {
  nodes: NetworkNode[];
  edges: Edge[];
  plan?: PlannedSubnet[];
  sites?: Site[];
  siteLinks?: SiteLink[];
  physical?: PhysicalPlan;
  flowTests?: FlowTest[];
};
export type ProjectSnapshot = { name: string; topology: Topology; dossier?: DossierDetails };
export type ProjectVersion = { id: string; label: string; createdAt: string; snapshot: ProjectSnapshot };
export type Project = ProjectSnapshot & { id: string; folder?: string; versions?: ProjectVersion[] };
export type ProjectStore = {
  version: 3;
  activeProjectId: string;
  projects: Project[];
  archived?: Project[];
  trash?: Project[];
};
export type History<T> = { past: T[]; present: T; future: T[] };

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function text(value: unknown): value is string {
  return typeof value === "string" && value.length <= 4096;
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
type Shape = true | [Shape] | { [key: string]: Shape };

// Only these fields can cross the project boundary. Credentials have no project field.
const addressShape = { address: true, prefix: true } satisfies Shape;
const deviceShape = {
  vendor: true,
  kind: true,
  hostname: true,
  model: true,
  firmware: true,
  cpe: true,
  siteId: true,
  management: { ...addressShape, gateway: true },
  vlans: [{ id: true, name: true }],
  ports: [
    {
      name: true,
      mode: true,
      vlan: true,
      allowedVlans: true,
      ...addressShape,
      enabled: true,
      gateway: true,
      dhcp: true,
      ipv6: true,
      ipv6Gateway: true,
      ipv6Advertisement: { mode: true, dns: true },
      vrf: true,
      ospfArea: true,
      natRole: true,
      aclIn: true,
      portfast: true,
      zone: true,
      dhcpRelay: true,
      nativeVlan: true,
      subinterfaces: [{ ...addressShape, vlan: true, enabled: true }],
    },
  ],
  ssids: [
    { name: true, vlan: true, security: true, guest: true, radius: true },
  ],
  services: {
    os: true,
    dhcp: true,
    dns: {
      zone: true,
      forwarders: [true],
      records: [{ name: true, address: true }],
    },
    ad: { domain: true, netbios: true },
    radius: { group: true, clients: [{ name: true, address: true }] },
    ntp: { servers: [true] },
    snmp: { manager: true, username: true },
    syslog: { destination: true },
  },
  firewall: {
    sdwan: { members: [{ interface: true, gateway: true, priority: true }], probeTarget: true, latencyMs: true, lossPercent: true },
    objects: [{ name: true, ...addressShape }],
    policies: [
      {
        name: true,
        from: true,
        to: true,
        source: true,
        destination: true,
        services: [true],
        action: true,
        nat: true,
      },
    ],
    vips: [
      {
        name: true,
        externalIp: true,
        mappedIp: true,
        interface: true,
        externalPort: true,
        mappedPort: true,
        protocol: true,
      },
    ],
    vpn: [
      {
        name: true,
        interface: true,
        remoteGateway: true,
        localNetwork: true,
        localPrefix: true,
        remoteNetwork: true,
        remotePrefix: true,
        traffic: { services: [true], outbound: true, inbound: true, route: true, blackhole: true },
      },
    ],
    relays: [{ interface: true, server: true }],
  },
  bgp: {
    asn: true,
    neighbors: [{ address: true, asn: true }],
    networks: [addressShape],
  },
  vrrp: [{ interface: true, group: true, virtualIp: true, priority: true }],
  routes: [{ network: true, prefix: true, nextHop: true, distance: true, vrf: true }],
  ipv6Routes: [{ destination: true, nextHop: true, distance: true }],
  dhcpPools: [
    {
      name: true,
      ...addressShape,
      gateway: true,
      first: true,
      last: true,
      dns: true,
    },
  ],
  ospf: { process: true, routerId: true },
  acls: [
    {
      name: true,
      rules: [
        {
          action: true,
          protocol: true,
          source: addressShape,
          destination: addressShape,
          destinationPort: true,
        },
      ],
    },
  ],
  nat: { network: true, prefix: true, outside: true },
  stp: true,
  bundles: [{ id: true, ports: [true] }],
} satisfies Shape;

function projectFields(value: unknown, shape: Shape): unknown {
  if (shape === true)
    return typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
      ? value
      : undefined;
  if (Array.isArray(shape))
    return Array.isArray(value)
      ? value.map((item) => projectFields(item, shape[0]))
      : undefined;
  if (!record(value)) return undefined;
  return Object.fromEntries(
    Object.entries(shape)
      .filter(([key]) => Object.hasOwn(value, key))
      .map(([key, field]) => [key, projectFields(value[key], field)]),
  );
}

export const MAX_PROJECT_BYTES = 5 * 1024 * 1024;
function parseProjectJson(source: string): unknown {
  if (
    source.length > MAX_PROJECT_BYTES ||
    new TextEncoder().encode(source).byteLength > MAX_PROJECT_BYTES
  )
    fail();
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    return fail();
  }
  checkBounds(value);
  return value;
}
function checkBounds(value: unknown): void {
  const pending: { value: unknown; depth: number }[] = [{ value, depth: 0 }];
  let count = 0;
  while (pending.length) {
    const item = pending.pop()!;
    if (++count > 100000 || item.depth > 32) fail();
    if (typeof item.value === "string" && !text(item.value)) fail();
    if (Array.isArray(item.value)) {
      if (item.value.length > 10000) fail();
      for (const child of item.value)
        pending.push({ value: child, depth: item.depth + 1 });
    } else if (record(item.value)) {
      for (const [key, child] of Object.entries(item.value)) {
        if (
          key.length > 128 ||
          ["__proto__", "prototype", "constructor"].includes(key)
        )
          fail();
        pending.push({ value: child, depth: item.depth + 1 });
      }
    }
  }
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
    optional(port.ipv6Gateway, text) &&
    optional(port.ipv6Advertisement, item => record(item) && (item.mode === "slaac" || item.mode === "stateless" || item.mode === "stateful") && optional(item.dns, text)) &&
    optional(port.vrf, text) &&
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
          text(route.nextHop) && optional(route.distance, v => integer(v, 1, 254)) && optional(route.vrf, text),
      ),
    ) &&
    optional(device.ipv6Routes, item => listOf(item, route => record(route) && text(route.destination) && text(route.nextHop) && optional(route.distance, v => integer(v, 1, 254)))) &&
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
              ["ip", "icmp", "tcp", "udp"].includes(String(rule.protocol)) &&
              optional(rule.destinationPort, v => (rule.protocol === "tcp" || rule.protocol === "udp") && integer(v, 1, 65535)) &&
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
    optional(value.sdwan, item => record(item) &&
      listOf(item.members, member => record(member) && text(member.interface) && text(member.gateway) && integer(member.priority, 1, 255)) &&
      text(item.probeTarget) && integer(item.latencyMs, 1, 60000) && integer(item.lossPercent, 0, 100)) &&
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
        integer(item.remotePrefix, 0, 32) &&
        optional(item.traffic, traffic => record(traffic) && listOf(traffic.services, text) &&
          ["outbound", "inbound", "route", "blackhole"].every(key => typeof traffic[key] === "boolean")),
    ) &&
    listOf(
      value.relays,
      (item) => record(item) && text(item.interface) && text(item.server),
    )
  );
}

export function readDevice(value: unknown): Device {
  if (
    !record(value) ||
    !text(value.vendor) ||
    !value.vendor ||
    !text(value.kind) ||
    !kinds.includes(value.kind as DeviceKind) ||
    !text(value.hostname) ||
    !Array.isArray(value.vlans) ||
    !Array.isArray(value.ports) ||
    value.vlans.length > 4094 ||
    value.ports.length > 256 ||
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
  return projectFields(
    {
      ...value,
      vendor: value.vendor,
      kind: value.kind as DeviceKind,
      hostname: value.hostname,
      vlans,
      ports,
    },
    deviceShape,
  ) as Device;
}

export function readTopology(value: unknown): Topology {
  checkBounds(value);
  if (
    !record(value) ||
    !Array.isArray(value.nodes) ||
    !Array.isArray(value.edges) ||
    value.nodes.length > 1500 ||
    value.edges.length > 3000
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
  const siteData = readSites(value, nodes);
  const flowTests = readFlowTests(value.flowTests);
  if (
    value.physical !== undefined &&
    !validPhysical(value.physical, { nodes, edges, ...siteData })
  )
    fail();
  return {
    nodes,
    edges,
    ...(value.plan
      ? {
          plan: projectFields(value.plan, [
            {
              name: true,
              hosts: true,
              network: true,
              prefix: true,
              first: true,
              last: true,
              broadcast: true,
            },
          ]) as PlannedSubnet[],
        }
      : {}),
    ...siteData,
    ...(flowTests ? { flowTests } : {}),
    ...(value.physical !== undefined
      ? { physical: value.physical as PhysicalPlan }
      : {}),
  };
}

export function readFlowTests(value: unknown): FlowTest[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 100 || !value.every(item => record(item) &&
      text(item.id) && item.id.length > 0 && text(item.name) && item.name.trim().length > 0 && item.name.length <= 120 &&
      text(item.source) && text(item.target) && item.source !== item.target &&
      (item.protocol === "icmp" || item.protocol === "tcp" || item.protocol === "udp") &&
      integer(item.sourcePort, 1, 65535) && integer(item.destinationPort, 1, 65535) &&
      (item.expected === "reachable" || item.expected === "blocked") && optional(item.failureEdge, text))) fail();
  if (new Set(value.map(item => item.id)).size !== value.length) fail();
  return value.map(({ id, name, source, target, protocol, sourcePort, destinationPort, expected, failureEdge }) => ({
    id, name, source, target, protocol, sourcePort, destinationPort, expected, ...(failureEdge ? { failureEdge } : {}),
  }));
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
  return {
    sites: sites.map(({ id, name, network, prefix }) => ({
      id,
      name,
      network,
      prefix,
    })),
    siteLinks: siteLinks.map(({ id, source, target, transport }) => ({
      id,
      source,
      target,
      transport,
    })),
  };
}

/** Remove React Flow's transient selection and measurement state before saving. */
export function snapshotTopology(topology: Topology): Topology {
  return {
    ...(topology.flowTests ? { flowTests: readFlowTests(topology.flowTests) } : {}),
    ...(topology.physical
      ? {
          physical: {
            racks: topology.physical.racks.map(
              ({ id, name, sizeU, siteId }) => ({ id, name, sizeU, siteId }),
            ),
            placements: topology.physical.placements.map(
              ({ nodeId, rackId, bottomU, heightU }) => ({
                nodeId,
                rackId,
                bottomU,
                heightU,
              }),
            ),
            ports: topology.physical.ports.map(
              ({ nodeId, port, media, poeMaxWatts, drawWatts }) => ({
                nodeId,
                port,
                media: [...media],
                poeMaxWatts,
                drawWatts,
              }),
            ),
            cables: topology.physical.cables.map(({ edgeId, medium }) => ({
              edgeId,
              medium,
            })),
            power: topology.physical.power.map(({ nodeId, watts }) => ({
              nodeId,
              watts,
            })),
            ...(topology.physical.assets
              ? {
                  assets: topology.physical.assets.map(
                    ({ id, rackId, name, kind, bottomU, heightU }) => ({
                      id,
                      rackId,
                      name,
                      kind,
                      bottomU,
                      heightU,
                    }),
                  ),
                }
              : {}),
          },
        }
      : {}),
    ...(topology.plan
      ? {
          plan: projectFields(topology.plan, [
            {
              name: true,
              hosts: true,
              network: true,
              prefix: true,
              first: true,
              last: true,
              broadcast: true,
            },
          ]) as PlannedSubnet[],
        }
      : {}),
    ...(topology.sites
      ? {
          sites: topology.sites.map(({ id, name, network, prefix }) => ({
            id,
            name,
            network,
            prefix,
          })),
          siteLinks: (topology.siteLinks ?? []).map(
            ({ id, source, target, transport }) => ({
              id,
              source,
              target,
              transport,
            }),
          ),
        }
      : {}),
    nodes: topology.nodes.map(({ id, type, position, data }) => ({
      id,
      type,
      position: { ...position },
      data: projectFields(data, deviceShape) as Device,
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

function dossierProperty(value: unknown): { dossier?: DossierDetails } {
  const dossier = readDossierDetails(value);
  return dossier ? { dossier } : {};
}

function readProjectSnapshot(value: unknown): ProjectSnapshot {
  if (!record(value) || !text(value.name) || !value.name.trim()) return fail();
  return { name: value.name, topology: readTopology(value.topology), ...dossierProperty(value.dossier) };
}

function readStoredProject(value: unknown): Project {
  if (!record(value) || !text(value.id) || !value.id) return fail();
  const folder = text(value.folder) ? value.folder.trim().slice(0, 120) : "";
  const versions: ProjectVersion[] = [];
  if (value.versions !== undefined) {
    if (!Array.isArray(value.versions)) return fail();
    for (const version of value.versions) {
      if (!record(version) || !text(version.id) || !version.id || !text(version.label) || !version.label.trim() ||
          !text(version.createdAt) || !Number.isFinite(Date.parse(version.createdAt))) return fail();
      versions.push({ id: version.id, label: version.label, createdAt: version.createdAt, snapshot: readProjectSnapshot(version.snapshot) });
    }
    if (new Set(versions.map(version => version.id)).size !== versions.length) return fail();
  }
  return { id: value.id, ...readProjectSnapshot(value), ...(folder ? { folder } : {}), ...(versions.length ? { versions } : {}) };
}

export function projectSnapshot(project: ProjectSnapshot): ProjectSnapshot {
  return { name: project.name, topology: snapshotTopology(project.topology), ...dossierProperty(project.dossier) };
}

function storedProject(project: Project): Project {
  return {
    id: project.id, ...projectSnapshot(project),
    ...(project.folder?.trim() ? { folder: project.folder.trim().slice(0, 120) } : {}),
    ...(project.versions?.length ? { versions: project.versions.map(version => ({
      id: version.id, label: version.label, createdAt: version.createdAt, snapshot: projectSnapshot(version.snapshot),
    })) } : {}),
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

/** Decode the current local format without silently replacing invalid data. */
function decodeProjectStore(source: string): ProjectStore {
  const value: unknown = parseProjectJson(source);
  if (
    !record(value) ||
    (value.version !== 2 && value.version !== 3) ||
    !text(value.activeProjectId) ||
    !Array.isArray(value.projects) ||
    !value.projects.length
  )
    fail();
  const projects = value.projects.map(readStoredProject);
  if (value.archived !== undefined && !Array.isArray(value.archived) || value.trash !== undefined && !Array.isArray(value.trash)) return fail();
  const archived = (value.archived ?? []).map(readStoredProject);
  const trash = (value.trash ?? []).map(readStoredProject);
  const all = [...projects, ...archived, ...trash];
  if (new Set(all.map(project => project.id)).size !== all.length ||
      !projects.some(project => project.id === value.activeProjectId)) fail();
  return { version: 3, activeProjectId: value.activeProjectId, projects,
    ...(archived.length ? { archived } : {}), ...(trash.length ? { trash } : {}) };
}

/** Use this before autosave to preserve an unreadable local save for recovery. */
export function isReadableProjectStore(source: string): boolean {
  try {
    decodeProjectStore(source);
    return true;
  } catch {
    return false;
  }
}

export function loadProjectStore(
  storageText: string | null,
  legacyText: string | null,
  fallback: Topology,
): ProjectStore {
  if (storageText) {
    try {
      return decodeProjectStore(storageText);
    } catch {
      /* Try the previous local format before using the example. */
    }
  }
  if (legacyText) {
    try {
      return createProjectStore(readTopology(parseProjectJson(legacyText)));
    } catch {
      /* Use the example if the legacy data is invalid. */
    }
  }
  return createProjectStore(fallback);
}

export function serializeProjectStore(store: ProjectStore): string {
  const serialized = JSON.stringify({
    version: 3,
    activeProjectId: store.activeProjectId,
    projects: store.projects.map(storedProject),
    ...(store.archived?.length ? { archived: store.archived.map(storedProject) } : {}),
    ...(store.trash?.length ? { trash: store.trash.map(storedProject) } : {}),
  });
  // Reject a store that could not be loaded again, before replacing the prior save.
  decodeProjectStore(serialized);
  return serialized;
}

export function exportProject(project: Project): string {
  const value = { version: 3, project: storedProject(project) };
  const pretty = JSON.stringify(value, null, 2);
  return new TextEncoder().encode(pretty).byteLength <= MAX_PROJECT_BYTES ? pretty : JSON.stringify(value);
}

export function importProject(source: string): Project {
  let value: unknown;
  try {
    value = parseProjectJson(source);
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
  const imported = readStoredProject(project);
  return { ...imported, name: imported.name.trim() };
}

/** Import as a separate project when an ID already exists. */
export function addProject(
  store: ProjectStore,
  project: Project,
): ProjectStore {
  let id = project.id;
  let suffix = 2;
  while ([...store.projects, ...(store.archived ?? []), ...(store.trash ?? [])].some(existing => existing.id === id))
    id = `${project.id}-${suffix++}`;
  return {
    ...store,
    activeProjectId: id,
    projects: [...store.projects, { ...project, id }],
  };
}

/** Remove a local project while keeping a valid active project. */
export function deleteProject(store: ProjectStore, id: string, replacement: Project): ProjectStore {
  if (!store.projects.some(project => project.id === id)) return store;
  const projects = store.projects.filter(project => project.id !== id);
  if (!projects.length) return addProject({ ...store, projects }, replacement);
  return {
    ...store,
    projects,
    activeProjectId: store.activeProjectId === id ? projects[0].id : store.activeProjectId,
  };
}

export function duplicateProject(store: ProjectStore, id: string, newId: string, name: string): ProjectStore {
  const project = store.projects.find(item => item.id === id);
  if (!project) return store;
  return addProject(store, { ...structuredClone(project), id: newId, name });
}

/** Place each connected component in left-to-right breadth-first columns. */
export function layoutTopology(topology: Topology, direction: "horizontal" | "vertical" = "horizontal"): Topology {
  const adjacency = new Map(
    topology.nodes.map((node) => [node.id, [] as string[]]),
  );
  for (const edge of topology.edges) {
    adjacency.get(edge.source)?.push(edge.target);
    adjacency.get(edge.target)?.push(edge.source);
  }
  const positions = new Map<string, { x: number; y: number }>();
  const columnWidth = topology.nodes.some(node => node.data.ports.length > 10) ? 320 : 270;
  const rowHeight = Math.max(210, ...topology.nodes.map(node =>
    node.data.ports.length > 10 ? 150 + Math.ceil(node.data.ports.length / 12) * 32 : 210));
  let rowOffset = 0;
  const roots = [...topology.nodes].sort((a, b) => {
    const rank = (node: NetworkNode) =>
      (node.data.kind === "router" || node.data.kind === "firewall") ? 0 : node.data.kind === "switch" ? 1 : 2;
    return rank(a) - rank(b);
  });
  for (const root of roots) {
    if (positions.has(root.id)) continue;
    const queue = [root.id];
    const visited = new Set(queue);
    const children = new Map<string, string[]>();
    for (let index = 0; index < queue.length; index++) {
      const id = queue[index];
      const descendants = [...new Set(adjacency.get(id) ?? [])].filter(neighbor => !visited.has(neighbor));
      children.set(id, descendants);
      for (const neighbor of descendants) {
        visited.add(neighbor);
        queue.push(neighbor);
      }
    }
    // Allocate each branch its own consecutive rows and center its parent over it.
    let nextRow = rowOffset;
    function placeBranch(id: string, depth: number): number {
      const descendants = children.get(id) ?? [];
      const rows = descendants.map(child => placeBranch(child, depth + 1));
      const row = rows.length ? (rows[0] + rows[rows.length - 1]) / 2 : nextRow++;
      positions.set(id, direction === "vertical"
        ? { x: row * columnWidth, y: depth * rowHeight }
        : { x: depth * columnWidth, y: row * rowHeight });
      return row;
    }
    placeBranch(root.id, 0);
    rowOffset = nextRow + 1;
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
