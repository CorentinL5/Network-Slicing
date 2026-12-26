type Schema = Record<string, unknown>;
const string: Schema = { type: "string", maxLength: 4096 };
const id: Schema = {
  type: "string",
  minLength: 1,
  maxLength: 512,
  pattern: "^[A-Za-z0-9_./:-]+$",
};
const bool: Schema = { type: "boolean" };
const integer = (minimum: number, maximum: number): Schema => ({
  type: "integer",
  minimum,
  maximum,
});
const choice = (...values: string[]): Schema => ({
  type: "string",
  enum: values,
});
const array = (items: Schema, maxItems = 1000): Schema => ({
  type: "array",
  items,
  maxItems,
});
const object = (
  properties: Record<string, Schema>,
  required = Object.keys(properties),
): Schema => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const prefix = integer(0, 32);
const vlan = integer(1, 4094);
const address = { address: string, prefix };
const addressObject = object(address);
const physical = object(
  {
    racks: array(
      object({ id, name: string, sizeU: integer(6, 48), siteId: id }, [
        "id",
        "name",
        "sizeU",
      ]),
      1500,
    ),
    placements: array(
      object({
        nodeId: id,
        rackId: id,
        bottomU: integer(1, 48),
        heightU: integer(1, 48),
      }),
      1500,
    ),
    ports: array(
      object(
        {
          nodeId: id,
          port: string,
          media: {
            ...array(choice("copper", "fiber", "dac"), 3),
            minItems: 1,
            uniqueItems: true,
          },
          poeMaxWatts: { type: "number", minimum: 0, maximum: 100000 },
          drawWatts: { type: "number", minimum: 0, maximum: 100000 },
        },
        ["nodeId", "port", "media"],
      ),
      10000,
    ),
    cables: array(
      object({ edgeId: id, medium: choice("copper", "fiber", "dac") }),
      3000,
    ),
    power: array(
      object({
        nodeId: id,
        watts: { type: "number", minimum: 0, maximum: 100000 },
      }),
      1500,
    ),
    assets: array(
      object({
        id,
        rackId: id,
        name: string,
        kind: choice("patch-panel", "ups", "shelf", "cable-management"),
        bottomU: integer(1, 48),
        heightU: integer(1, 48),
      }),
      1500,
    ),
  },
  ["racks", "placements", "ports", "cables", "power"],
);
const port = object(
  {
    name: string,
    mode: choice("access", "trunk", "routed"),
    vlan,
    allowedVlans: string,
    ...address,
    enabled: bool,
    gateway: string,
    dhcp: bool,
    ipv6: string,
    subinterfaces: array(object({ ...address, vlan, enabled: bool }), 256),
    ospfArea: integer(0, 4294967295),
    natRole: choice("inside", "outside"),
    aclIn: string,
    portfast: bool,
    zone: choice("lan", "wan", "dmz", "management"),
    dhcpRelay: string,
    nativeVlan: vlan,
  },
  ["name", "mode", "vlan", "allowedVlans", "address", "prefix", "enabled"],
);
const services = object(
  {
    os: choice("windows2022", "windows2025", "linux"),
    dhcp: bool,
    dns: object({
      zone: string,
      forwarders: array(string),
      records: array(object({ name: string, address: string })),
    }),
    ad: object({ domain: string, netbios: string }),
    radius: object({
      group: string,
      clients: array(object({ name: string, address: string })),
    }),
    ntp: object({ servers: array(string) }),
    snmp: object({ manager: string, username: string }),
    syslog: object({ destination: string }),
  },
  [],
);
const firewall = object({
  objects: array(object({ name: string, ...address })),
  policies: array(
    object({
      name: string,
      from: string,
      to: string,
      source: string,
      destination: string,
      services: array(string),
      action: choice("accept", "deny"),
      nat: bool,
    }),
  ),
  vips: array(
    object({
      name: string,
      externalIp: string,
      mappedIp: string,
      interface: string,
      externalPort: integer(1, 65535),
      mappedPort: integer(1, 65535),
      protocol: choice("tcp", "udp"),
    }),
  ),
  vpn: array(
    object({
      name: string,
      interface: string,
      remoteGateway: string,
      localNetwork: string,
      localPrefix: prefix,
      remoteNetwork: string,
      remotePrefix: prefix,
    }),
  ),
  relays: array(object({ interface: string, server: string })),
});
const device = object(
  {
    vendor: string,
    kind: choice("switch", "router", "pc", "firewall", "ap", "server", "nas"),
    hostname: string,
    vlans: array(object({ id: vlan, name: string }), 4094),
    ports: array(port, 256),
    model: string,
    firmware: string,
    cpe: string,
    siteId: string,
    management: object({ ...address, gateway: string }),
    ssids: array(
      object(
        {
          name: string,
          vlan,
          security: choice(
            "wpa2-personal",
            "wpa3-personal",
            "wpa2-enterprise",
            "wpa3-enterprise",
          ),
          guest: bool,
          radius: string,
        },
        ["name", "vlan"],
      ),
    ),
    services,
    firewall,
    bgp: object({
      asn: integer(1, 4294967295),
      neighbors: array(
        object({ address: string, asn: integer(1, 4294967295) }),
      ),
      networks: array(addressObject),
    }),
    vrrp: array(
      object({
        interface: string,
        group: integer(1, 255),
        virtualIp: string,
        priority: integer(1, 254),
      }),
    ),
    routes: array(object({ network: string, prefix, nextHop: string })),
    dhcpPools: array(
      object({
        name: string,
        ...address,
        gateway: string,
        first: string,
        last: string,
        dns: string,
      }),
    ),
    ospf: object({ process: integer(1, 65535), routerId: string }),
    acls: array(
      object({
        name: string,
        rules: array(
          object({
            action: choice("permit", "deny"),
            protocol: choice("ip", "icmp"),
            source: addressObject,
            destination: addressObject,
          }),
        ),
      }),
    ),
    nat: object({ network: string, prefix, outside: string }),
    stp: choice("rapid-pvst", "pvst"),
    bundles: array(
      object({ id: integer(1, 65535), ports: array(string, 256) }),
    ),
  },
  ["vendor", "kind", "hostname", "vlans", "ports"],
);
export const topologySchema = object(
  {
    nodes: array(
      object({
        id,
        type: choice("device"),
        position: object({
          x: { type: "number", minimum: -1000000, maximum: 1000000 },
          y: { type: "number", minimum: -1000000, maximum: 1000000 },
        }),
        data: device,
      }),
      1500,
    ),
    edges: array(
      object({
        id,
        source: id,
        target: id,
        sourceHandle: string,
        targetHandle: string,
      }),
      3000,
    ),
    plan: array(
      object({
        name: string,
        hosts: integer(1, 4294967294),
        network: string,
        prefix,
        first: string,
        last: string,
        broadcast: string,
      }),
    ),
    sites: array(object({ id, name: string, network: string, prefix }), 1000),
    siteLinks: array(
      object({
        id,
        source: id,
        target: id,
        transport: choice("wan", "internet", "vpn"),
      }),
      3000,
    ),
    physical,
  },
  ["nodes", "edges"],
);
const name: Schema = {
  type: "string",
  minLength: 1,
  maxLength: 128,
  pattern: "\\S",
};
const dossier = object({
  dueDate: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", maxLength: 10 },
  stage: { type: "string", enum: ["planned", "design", "review", "intervention", "completed"] },
  client: { type: "string", maxLength: 120, pattern: "^[^\\u0000-\\u001f\\u007f]*$" },
  reference: { type: "string", maxLength: 80, pattern: "^[^\\u0000-\\u001f\\u007f]*$" },
  technician: { type: "string", maxLength: 120, pattern: "^[^\\u0000-\\u001f\\u007f]*$" },
  scope: { type: "string", maxLength: 1000, pattern: "^[^\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f\\u007f]*$" },
}, []);
export const createSchema = object({ name, topology: topologySchema, dossier }, ["name", "topology"]);
export const updateSchema = object({
  name,
  topology: topologySchema,
  dossier,
  expectedRevision: integer(1, 2147483646),
}, ["name", "topology", "expectedRevision"]);
