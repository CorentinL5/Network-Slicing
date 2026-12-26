import {
  ipv4ToNumber,
  numberToIpv4,
  subnetMask,
  type Address,
  type Device,
} from "./model.ts";

export function networkOf(address: string, prefix: number): number {
  subnetMask(prefix);
  const size = 2 ** (32 - prefix);
  return Math.floor(ipv4ToNumber(address) / size) * size;
}
export function contains(network: Address, address: string): boolean {
  return (
    networkOf(network.address, network.prefix) ===
    networkOf(address, network.prefix)
  );
}
export function validateHost(address: string, prefix: number) {
  const value = ipv4ToNumber(address);
  const network = networkOf(address, prefix);
  if (
    prefix < 31 &&
    (value === network || value === network + 2 ** (32 - prefix) - 1)
  )
    throw new Error(`${address}/${prefix} n’est pas une adresse hôte.`);
}
export function validateNetwork(address: string, prefix: number) {
  if (networkOf(address, prefix) !== ipv4ToNumber(address))
    throw new Error(`${address}/${prefix} n’est pas aligné.`);
}
export function wildcard(prefix: number) {
  subnetMask(prefix);
  return numberToIpv4(2 ** (32 - prefix) - 1);
}
export function validIdentifier(value: string) {
  return /^[a-zA-Z][a-zA-Z0-9_-]{0,62}$/.test(value);
}
export function validateIpv6(value: string) {
  const [address, prefix, extra] = value.split("/");
  if (
    extra !== undefined ||
    !/^\d{1,3}$/.test(prefix ?? "") ||
    Number(prefix) > 128 ||
    !/^[0-9a-f:]+$/i.test(address)
  )
    throw new Error(`IPv6 invalide : ${value}`);
  // URL parsing validates compressed notation and the number of hextets.
  try {
    new URL(`http://[${address}]/`);
  } catch {
    throw new Error(`IPv6 invalide : ${value}`);
  }
}
export function validateDhcp(device: Device) {
  const pools = device.dhcpPools ?? [];
  const names = new Set<string>();
  for (const pool of pools) {
    if (!validIdentifier(pool.name) || names.has(pool.name))
      throw new Error(`Pool DHCP invalide : ${pool.name}`);
    names.add(pool.name);
    validateNetwork(pool.address, pool.prefix);
    if (pool.prefix > 30)
      throw new Error(
        "Un pool DHCP doit contenir au moins deux adresses hôtes.",
      );
    for (const value of [pool.gateway, pool.first, pool.last]) {
      validateHost(value, pool.prefix);
      if (!contains(pool, value))
        throw new Error(`${value} hors du pool ${pool.name}.`);
    }
    if (ipv4ToNumber(pool.first) > ipv4ToNumber(pool.last))
      throw new Error(`Plage DHCP inversée : ${pool.name}`);
    if (
      ipv4ToNumber(pool.gateway) >= ipv4ToNumber(pool.first) &&
      ipv4ToNumber(pool.gateway) <= ipv4ToNumber(pool.last)
    )
      throw new Error(`La passerelle est dans la plage DHCP ${pool.name}.`);
    if (pool.dns) ipv4ToNumber(pool.dns);
    if (
      pools.some(
        (other) =>
          other !== pool &&
          (contains(pool, other.address) || contains(other, pool.address)),
      )
    )
      throw new Error("Les réseaux des pools DHCP se chevauchent.");
  }
}
export function validateRouteDistance(distance?: number) {
  if (distance !== undefined && (!Number.isInteger(distance) || distance < 1 || distance > 254)) throw new Error("Distance administrative invalide (1–254).");
}

export function ensureAdvancedSupport(device: Device) {
  if ((device.ports.some(port => port.vrf || port.ipv6Advertisement) || device.routes?.some(route => route.vrf)) && !(device.vendor === "cisco" && device.kind === "router")) throw new Error("VRF et annonces IPv6 : profil Cisco routeur requis.");
  if (device.firewall?.sdwan && !(device.vendor === "fortinet" && device.kind === "firewall")) throw new Error("SD-WAN : profil FortiGate requis.");
  if ((device.ports.some(port => port.vrf || port.ipv6Advertisement) || device.routes?.some(route => route.vrf)) && !(device.vendor === "cisco" && device.kind === "router"))
    throw new Error("VRF Lite et annonces IPv6 : profil routeur Cisco requis.");
  if (device.kind !== "pc" && device.ports.some(port => port.ipv6Gateway)) throw new Error("Passerelle IPv6 : prise en charge sur poste client uniquement.");
  if (device.ipv6Routes?.length && !(device.vendor === "cisco" && device.kind === "router")) throw new Error(`${device.hostname} : routage statique IPv6 non pris en charge.`);
  if (
    ["cisco", "fortinet", "servers"].includes(device.vendor) ||
    device.kind === "pc"
  )
    return;
  if (
    (device.routes?.length && device.vendor !== "mikrotik") ||
    device.dhcpPools?.length ||
    device.ospf ||
    device.acls?.length ||
    device.nat ||
    device.stp ||
    device.bundles?.length ||
    device.services ||
    device.firewall ||
    device.bgp ||
    device.vrrp?.length ||
    device.ports.some(
      (port) =>
        port.subinterfaces?.length ||
        port.ipv6 ||
        port.ospfArea !== undefined ||
        port.aclIn ||
        port.natRole ||
        port.portfast ||
        port.dhcp ||
        port.dhcpRelay ||
        (port.nativeVlan !== undefined &&
          !["unifi", "omada"].includes(device.vendor)),
    )
  )
    throw new Error(
      `${device.hostname} : les options avancées ne sont pas encore prises en charge pour ce profil.`,
    );
}
