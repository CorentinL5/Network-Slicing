import type { Topology } from "./projects.ts";

const MAX = (1n << 128n) - 1n;

/** Parse an IPv6 address without a zone identifier. */
export function parseIpv6(address: string): bigint {
  if (!address || address.includes("%") || /\s/.test(address))
    throw new Error("Adresse IPv6 invalide.");
  let text = address.toLowerCase();
  if (text.includes(".")) {
    const last = text.lastIndexOf(":");
    const parts = text.slice(last + 1).split(".");
    if (last < 0 || parts.length !== 4 || parts.some(p => !/^\d{1,3}$/.test(p) || Number(p) > 255 || (p.length > 1 && p[0] === "0")))
      throw new Error("Adresse IPv6 invalide.");
    const bytes = parts.map(Number);
    text = text.slice(0, last + 1) + ((bytes[0] << 8) | bytes[1]).toString(16) + ":" + ((bytes[2] << 8) | bytes[3]).toString(16);
  }
  const halves = text.split("::");
  if (halves.length > 2) throw new Error("Adresse IPv6 invalide.");
  const split = (part: string) => part ? part.split(":") : [];
  const left = split(halves[0]);
  const right = halves.length === 2 ? split(halves[1]) : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1) ||
      [...left, ...right].some(p => !/^[0-9a-f]{1,4}$/.test(p)))
    throw new Error("Adresse IPv6 invalide.");
  const parts = [...left, ...Array(missing).fill("0"), ...right];
  return parts.reduce((value, part) => (value << 16n) | BigInt("0x" + part), 0n);
}

export function formatIpv6(value: bigint): string {
  if (value < 0n || value > MAX) throw new Error("Adresse IPv6 hors limites.");
  const parts = Array.from({ length: 8 }, (_, i) => Number((value >> BigInt((7 - i) * 16)) & 65535n).toString(16));
  let start = -1, length = 1;
  for (let i = 0; i < 8;) {
    if (parts[i] !== "0") { i++; continue; }
    let end = i;
    while (end < 8 && parts[end] === "0") end++;
    if (end - i > length) { start = i; length = end - i; }
    i = end;
  }
  if (start < 0) return parts.join(":");
  return parts.slice(0, start).join(":") + "::" + parts.slice(start + length).join(":");
}

export function ipv6Network(value: bigint, prefix: number): bigint {
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 128 || value < 0n || value > MAX)
    throw new Error("Préfixe IPv6 invalide.");
  const shift = BigInt(128 - prefix);
  return (value >> shift) << shift;
}

export function parseIpv6Cidr(cidr: string): { address: bigint; prefix: number; network: bigint; last: bigint } {
  const parts = cidr.trim().split("/");
  if (parts.length !== 2 || !/^\d{1,3}$/.test(parts[1]))
    throw new Error("Saisissez une adresse IPv6 avec son préfixe, par exemple 2001:db8::1/64.");
  const address = parseIpv6(parts[0]), prefix = Number(parts[1]);
  const network = ipv6Network(address, prefix);
  return { address, prefix, network, last: network + (1n << BigInt(128 - prefix)) - 1n };
}

/** Select a /64 by index within a parent network without enumerating the range. */
export function allocateIpv664(parent: string, index: string): string {
  const { network, prefix } = parseIpv6Cidr(parent);
  if (prefix > 64 || !/^\d{1,20}$/.test(index)) throw new Error("Le préfixe doit être /0 à /64 et l’index doit être positif ou nul.");
  const offset = BigInt(index);
  if (offset >= (1n << BigInt(64 - prefix))) throw new Error("Index /64 hors du préfixe parent.");
  return formatIpv6(network + (offset << 64n)) + "/64";
}

export interface Ipv6InventoryEntry {
  nodeId: string;
  device: string;
  port: string;
  cidr: string;
  enabled: boolean;
  network?: string;
  error?: string;
  linkLocal?: boolean;
  duplicate?: string;
}

export function ipv6Inventory(topology: Topology): Ipv6InventoryEntry[] {
  const seen = new Map<string, string>();
  const entries: Ipv6InventoryEntry[] = [];
  for (const node of topology.nodes) for (const port of node.data.ports) {
    if (!port.ipv6) continue;
    const entry: Ipv6InventoryEntry = { nodeId: node.id, device: node.data.hostname, port: port.name, cidr: port.ipv6, enabled: port.enabled };
    try {
      const { address, prefix, network } = parseIpv6Cidr(port.ipv6);
      if (address === 0n || (address >> 120n) === 255n) throw new Error("Une interface exige une adresse unicast utilisable.");
      entry.network = formatIpv6(network) + "/" + prefix;
      if (port.ipv6Gateway) {
        const gateway = parseIpv6(port.ipv6Gateway);
        if (gateway === 0n || gateway === address || (gateway >> 120n) === 255n || ipv6Network(gateway, prefix) !== network)
          throw new Error("Passerelle IPv6 invalide ou hors sous-réseau.");
      }
      entry.linkLocal = (address >> 118n) === 0x3fan;
      const key = formatIpv6(address);
      if (!entry.linkLocal) {
        entry.duplicate = seen.get(key);
        if (!entry.duplicate) seen.set(key, node.data.hostname + " " + port.name);
      }
    } catch (error) { entry.error = (error as Error).message; }
    entries.push(entry);
  }
  return entries;
}
