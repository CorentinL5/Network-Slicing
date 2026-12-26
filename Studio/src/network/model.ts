export type DeviceKind =
  "switch" | "router" | "pc" | "firewall" | "ap" | "server" | "nas";
export type PortMode = "access" | "trunk" | "routed";
export interface Vlan {
  id: number;
  name: string;
}
export interface Address {
  address: string;
  prefix: number;
}
export interface Subinterface extends Address {
  vlan: number;
  enabled: boolean;
}
export interface StaticRoute {
  network: string;
  prefix: number;
  nextHop: string;
  distance?: number;
  vrf?: string;
}
export interface Ipv6StaticRoute { destination: string; nextHop: string; distance?: number; }
export interface DhcpPool extends Address {
  name: string;
  gateway: string;
  first: string;
  last: string;
  dns: string;
}
export interface Ospf {
  process: number;
  routerId: string;
}
export interface AclRule {
  action: "permit" | "deny";
  protocol: "ip" | "icmp" | "tcp" | "udp";
  destinationPort?: number;
  source: Address;
  destination: Address;
}
export interface AccessList {
  name: string;
  rules: AclRule[];
}
export interface Nat {
  network: string;
  prefix: number;
  outside: string;
}
export interface Bundle {
  id: number;
  ports: string[];
}
export interface ServerServices {
  os?: "windows2022" | "windows2025" | "linux";
  dhcp?: boolean;
  dns?: {
    zone: string;
    forwarders: string[];
    records: { name: string; address: string }[];
  };
  ad?: { domain: string; netbios: string };
  radius?: { clients: { name: string; address: string }[]; group: string };
  ntp?: { servers: string[] };
  snmp?: { manager: string; username: string };
  syslog?: { destination: string };
}
export interface FirewallSettings {
  sdwan?: { members: { interface: string; gateway: string; priority: number }[]; probeTarget: string; latencyMs: number; lossPercent: number };
  objects: { name: string; address: string; prefix: number }[];
  policies: {
    name: string;
    from: string;
    to: string;
    source: string;
    destination: string;
    services: string[];
    action: "accept" | "deny";
    nat: boolean;
  }[];
  vips: {
    name: string;
    externalIp: string;
    mappedIp: string;
    interface: string;
    externalPort: number;
    mappedPort: number;
    protocol: "tcp" | "udp";
  }[];
  vpn: {
    name: string;
    interface: string;
    remoteGateway: string;
    localNetwork: string;
    localPrefix: number;
    remoteNetwork: string;
    remotePrefix: number;
    /** Declared intent for the logical data-plane model. Apply and verify on FortiOS separately. */
    traffic?: { services: string[]; outbound: boolean; inbound: boolean; route: boolean; blackhole: boolean };
  }[];
  relays: { interface: string; server: string }[];
}
export interface Bgp {
  asn: number;
  neighbors: { address: string; asn: number }[];
  networks: Address[];
}
export interface Vrrp {
  interface: string;
  group: number;
  virtualIp: string;
  priority: number;
}
export interface Port {
  name: string;
  mode: PortMode;
  vlan: number;
  allowedVlans: string;
  address: string;
  prefix: number;
  enabled: boolean;
  gateway?: string;
  dhcp?: boolean;
  ipv6?: string;
  ipv6Gateway?: string;
  ipv6Advertisement?: { mode: "slaac" | "stateless" | "stateful"; dns?: string };
  vrf?: string;
  subinterfaces?: Subinterface[];
  ospfArea?: number;
  natRole?: "inside" | "outside";
  aclIn?: string;
  portfast?: boolean;
  zone?: "lan" | "wan" | "dmz" | "management";
  dhcpRelay?: string;
  nativeVlan?: number;
}
export interface Device extends Record<string, unknown> {
  vendor: string;
  kind: DeviceKind;
  hostname: string;
  vlans: Vlan[];
  ports: Port[];
  model?: string;
  firmware?: string;
  cpe?: string;
  siteId?: string;
  management?: Address & { gateway: string };
  ssids?: {
    name: string;
    vlan: number;
    security?:
      "wpa2-personal" | "wpa3-personal" | "wpa2-enterprise" | "wpa3-enterprise";
    guest?: boolean;
    radius?: string;
  }[];
  services?: ServerServices;
  firewall?: FirewallSettings;
  bgp?: Bgp;
  vrrp?: Vrrp[];
  routes?: StaticRoute[];
  ipv6Routes?: Ipv6StaticRoute[];
  dhcpPools?: DhcpPool[];
  ospf?: Ospf;
  acls?: AccessList[];
  nat?: Nat;
  stp?: "rapid-pvst" | "pvst";
  bundles?: Bundle[];
}
export interface Configuration {
  filename: string;
  text: string;
  instructions?: string;
  attachments?: { filename: string; text: string }[];
}
export interface VendorAdapter {
  id: string;
  name: string;
  deviceKinds: DeviceKind[];
  profiles?: { id: string; name: string; kind: DeviceKind }[];
  createDevice(kind: DeviceKind, hostname: string, profile?: string): Device;
  generate(device: Device): Configuration;
}

export function ipv4ToNumber(address: string): number {
  const octets = address.split(".");
  if (
    octets.length !== 4 ||
    octets.some((value) => !/^\d{1,3}$/.test(value) || Number(value) > 255)
  ) {
    throw new Error(`Adresse IPv4 invalide : ${address}`);
  }
  return octets.reduce((value, octet) => value * 256 + Number(octet), 0);
}
export function numberToIpv4(value: number): string {
  return [24, 16, 8, 0].map((shift) => (value >>> shift) & 255).join(".");
}
export function subnetMask(prefix: number): string {
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32)
    throw new Error("Préfixe CIDR invalide.");
  return numberToIpv4(2 ** 32 - 2 ** (32 - prefix));
}
export function allocateSubnets(
  address: string,
  prefix: number,
  groups: number[],
) {
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32)
    throw new Error("Préfixe CIDR invalide.");
  const capacity = 2 ** (32 - prefix);
  const start = ipv4ToNumber(address);
  if (start % capacity !== 0)
    throw new Error("Utilisez une adresse réseau alignée sur le préfixe.");
  if (
    !groups.length ||
    groups.some(
      (size) => !Number.isSafeInteger(size) || size < 1 || size > 2 ** 32 - 2,
    )
  )
    throw new Error("Les groupes doivent être des entiers positifs.");
  let cursor = start;
  return [...groups]
    .sort((a, b) => b - a)
    .map((hosts) => {
      const bits = Math.ceil(Math.log2(hosts + 2));
      const blockSize = 2 ** bits;
      if (cursor + blockSize > start + capacity)
        throw new Error("Les groupes dépassent la capacité du réseau.");
      const result = {
        hosts,
        network: numberToIpv4(cursor),
        prefix: 32 - bits,
        first: numberToIpv4(cursor + 1),
        last: numberToIpv4(cursor + blockSize - 2),
        broadcast: numberToIpv4(cursor + blockSize - 1),
      };
      cursor += blockSize;
      return result;
    });
}
