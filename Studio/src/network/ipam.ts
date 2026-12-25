import { ipv4ToNumber, numberToIpv4 } from "./model.ts";
import { sitesOf } from "./audit.ts";
import type { Topology } from "./projects.ts";

export interface IpamAddress {
  siteId: string;
  site: string;
  device: string;
  interface: string;
  source: "port" | "subinterface" | "management";
  address: string;
  prefix: number;
  network: string;
  enabled: boolean;
}
export interface IpamSubnet {
  siteId: string | null;
  site: string;
  network: string;
  prefix: number;
  source: "planned" | "observed";
  name: string;
}
export interface IpamPool {
  siteId: string;
  site: string;
  device: string;
  name: string;
  network: string;
  prefix: number;
  first: string;
  last: string;
  gateway: string;
  capacity: number;
}
export interface IpamIssue {
  siteId: string | null;
  site: string;
  severity: "warning" | "error";
  message: string;
}
export interface IpamInventory {
  addresses: IpamAddress[];
  subnets: IpamSubnet[];
  pools: IpamPool[];
  issues: IpamIssue[];
}

function range(address: string, prefix: number) {
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32)
    throw new Error("Préfixe CIDR invalide.");
  const size = 2 ** (32 - prefix);
  const start = Math.floor(ipv4ToNumber(address) / size) * size;
  return { start, end: start + size - 1, network: numberToIpv4(start) };
}
type Interval<T> = {
  siteId: string | null;
  start: number;
  end: number;
  value: T;
};

/** Sweep intervals within each site. Stop consuming the generator when the report is full. */
function* overlappingPairs<T>(intervals: Interval<T>[]): Generator<[T, T]> {
  const groups = new Map<string | null, Interval<T>[]>();
  for (const interval of intervals) {
    const group = groups.get(interval.siteId) ?? [];
    group.push(interval);
    groups.set(interval.siteId, group);
  }
  for (const group of groups.values()) {
    group.sort((a, b) => a.start - b.start || b.end - a.end);
    let active: Interval<T>[] = [];
    for (const current of group) {
      active = active.filter((previous) => previous.end >= current.start);
      for (const previous of active) yield [previous.value, current.value];
      active.push(current);
    }
  }
}

/** Local inventory only. Addresses learned through DHCP and external IPAM systems are unavailable. */
export function buildIpamInventory(topology: Topology): IpamInventory {
  const addresses: IpamAddress[] = [],
    subnets: IpamSubnet[] = [],
    pools: IpamPool[] = [],
    issues: IpamIssue[] = [];
  const sites = sitesOf(topology);
  const siteIndex = new Map(sites.map((site) => [site.id, site]));
  const siteRanges = sites.flatMap((site) => {
    if (!site.network) return [];
    try {
      return [{ site, ...range(site.network, site.prefix) }];
    } catch {
      return [];
    }
  });
  const issueLimit = 250;
  let truncated = false;
  const issue = (
    siteId: string | null,
    site: string,
    severity: IpamIssue["severity"],
    message: string,
  ) => {
    if (issues.length >= issueLimit) {
      truncated = true;
      return;
    }
    issues.push({ siteId, site, severity, message });
  };
  const observed = new Set<string>();
  for (const { data: device } of topology.nodes) {
    const site = siteIndex.get(device.siteId ?? "") ?? sites[0];
    if (device.siteId && !siteIndex.has(device.siteId)) {
      issue(
        site.id,
        site.name,
        "warning",
        `${device.hostname} : site inconnu. Le site par défaut est utilisé.`,
      );
    }
    const addAddress = (
      address: string,
      prefix: number,
      name: string,
      source: IpamAddress["source"],
      enabled: boolean,
    ) => {
      if (!address) return;
      try {
        const subnet = range(address, prefix);
        const value = ipv4ToNumber(address);
        if (prefix < 31 && (value === subnet.start || value === subnet.end)) {
          issue(
            site.id,
            site.name,
            "warning",
            `${device.hostname} ${name} : ${address} est une adresse réseau ou de broadcast.`,
          );
        }
        addresses.push({
          siteId: site.id,
          site: site.name,
          device: device.hostname,
          interface: name,
          source,
          address,
          prefix,
          network: subnet.network,
          enabled,
        });
        const key = `${site.id}/${subnet.network}/${prefix}`;
        if (!observed.has(key)) {
          observed.add(key);
          subnets.push({
            siteId: site.id,
            site: site.name,
            network: subnet.network,
            prefix,
            source: "observed",
            name: "Interfaces",
          });
        }
      } catch {
        issue(
          site.id,
          site.name,
          "error",
          `${device.hostname} ${name} : adresse ou préfixe IPv4 invalide.`,
        );
      }
    };
    for (const port of device.ports) {
      if (port.mode === "routed" && !port.dhcp)
        addAddress(port.address, port.prefix, port.name, "port", port.enabled);
      for (const sub of port.subinterfaces ?? []) {
        addAddress(
          sub.address,
          sub.prefix,
          `${port.name}.${sub.vlan}`,
          "subinterface",
          port.enabled && sub.enabled,
        );
      }
    }
    if (device.management)
      addAddress(
        device.management.address,
        device.management.prefix,
        "Gestion",
        "management",
        true,
      );
    for (const pool of device.dhcpPools ?? []) {
      try {
        const subnet = range(pool.address, pool.prefix);
        const first = ipv4ToNumber(pool.first),
          last = ipv4ToNumber(pool.last),
          gateway = ipv4ToNumber(pool.gateway);
        if (
          pool.prefix > 30 ||
          ipv4ToNumber(pool.address) !== subnet.start ||
          first > last ||
          first <= subnet.start ||
          last >= subnet.end ||
          gateway <= subnet.start ||
          gateway >= subnet.end ||
          (gateway >= first && gateway <= last)
        )
          throw new Error();
        pools.push({
          siteId: site.id,
          site: site.name,
          device: device.hostname,
          name: pool.name,
          network: subnet.network,
          prefix: pool.prefix,
          first: pool.first,
          last: pool.last,
          gateway: pool.gateway,
          capacity: last - first + 1,
        });
      } catch {
        issue(
          site.id,
          site.name,
          "error",
          `${device.hostname} : plage DHCP ${pool.name} invalide.`,
        );
      }
    }
  }
  for (const plan of topology.plan ?? []) {
    try {
      const subnet = range(plan.network, plan.prefix);
      if (subnet.network !== plan.network) throw new Error();
      // Plans have no site field. Assign a site only when its range uniquely contains the plan.
      const matches = siteRanges.filter(
        (siteRange) =>
          siteRange.start <= subnet.start && siteRange.end >= subnet.end,
      );
      const site = matches.length === 1 ? matches[0].site : undefined;
      subnets.push({
        siteId: site?.id ?? null,
        site: site?.name ?? "Plan global",
        network: subnet.network,
        prefix: plan.prefix,
        source: "planned",
        name: plan.name,
      });
      if (matches.length > 1)
        issue(
          null,
          "Plan global",
          "warning",
          `${plan.name} : site ambigu pour ${plan.network}/${plan.prefix}.`,
        );
    } catch {
      issue(
        null,
        "Plan global",
        "error",
        `${plan.name} : sous-réseau planifié invalide.`,
      );
    }
  }
  const byAddress = new Map<string, IpamAddress[]>();
  for (const entry of addresses) {
    const key = `${entry.siteId}/${ipv4ToNumber(entry.address)}`;
    const entries = byAddress.get(key) ?? [];
    entries.push(entry);
    byAddress.set(key, entries);
  }
  for (const entries of byAddress.values()) {
    if (entries.length > 1) {
      const first = entries[0];
      issue(
        first.siteId,
        first.site,
        entries.filter((e) => e.enabled).length > 1 ? "error" : "warning",
        `${first.address} en double : ${entries
          .slice(0, 10)
          .map(
            (e) =>
              `${e.device} ${e.interface}${e.enabled ? "" : " (désactivée)"}`,
          )
          .join(
            ", ",
          )}${entries.length > 10 ? ` et ${entries.length - 10} autres` : ""}.`,
      );
    }
  }
  const subnetIntervals = subnets.map((subnet) => ({
    siteId: subnet.siteId,
    ...range(subnet.network, subnet.prefix),
    value: subnet,
  }));
  for (const [a, b] of overlappingPairs(subnetIntervals)) {
    if (issues.length >= issueLimit) {
      truncated = true;
      break;
    }
    if (a.network === b.network && a.prefix === b.prefix) {
      if (a.source === "planned" && b.source === "planned") {
        issue(
          a.siteId,
          a.site,
          "warning",
          `Sous-réseau planifié en double : ${a.network}/${a.prefix}.`,
        );
      }
    } else {
      issue(
        a.siteId,
        a.site,
        "warning",
        `Chevauchement : ${a.network}/${a.prefix} et ${b.network}/${b.prefix}.`,
      );
    }
  }
  const poolIntervals = pools.map((pool) => ({
    siteId: pool.siteId,
    start: ipv4ToNumber(pool.first),
    end: ipv4ToNumber(pool.last),
    value: pool,
  }));
  for (const [a, b] of overlappingPairs(poolIntervals)) {
    if (issues.length >= issueLimit) {
      truncated = true;
      break;
    }
    issue(
      a.siteId,
      a.site,
      "error",
      `Plages DHCP superposées : ${a.device}/${a.name} et ${b.device}/${b.name}.`,
    );
  }
  const addressesBySite = new Map<
    string,
    { value: number; entry: IpamAddress }[]
  >();
  for (const entry of addresses) {
    const list = addressesBySite.get(entry.siteId) ?? [];
    list.push({ value: ipv4ToNumber(entry.address), entry });
    addressesBySite.set(entry.siteId, list);
  }
  for (const list of addressesBySite.values())
    list.sort((a, b) => a.value - b.value);
  for (const pool of poolIntervals) {
    if (issues.length >= issueLimit) {
      truncated = true;
      break;
    }
    const list = addressesBySite.get(pool.siteId) ?? [];
    let low = 0,
      high = list.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (list[middle].value < pool.start) low = middle + 1;
      else high = middle;
    }
    for (let i = low; i < list.length && list[i].value <= pool.end; i++) {
      if (issues.length >= issueLimit) {
        truncated = true;
        break;
      }
      const address = list[i].entry;
      issue(
        pool.siteId,
        pool.value.site,
        "warning",
        `${address.address} (${address.device} ${address.interface}) se trouve dans la plage DHCP ${pool.value.name}. Vérifiez les exclusions.`,
      );
    }
  }
  if (truncated)
    issues.push({
      siteId: null,
      site: "Plan global",
      severity: "warning",
      message:
        "Rapport limité à 250 anomalies. Corrigez les conflits puis relancez l’inventaire.",
    });
  return { addresses, subnets, pools, issues };
}

/** Quote a CSV cell and neutralize spreadsheet formulas, including leading whitespace. */
export function escapeCsvCell(value: string | number): string {
  let text = String(value);
  let first = 0;
  while (
    first < text.length &&
    (text.charCodeAt(first) <= 32 || /\s/.test(text[first]))
  )
    first++;
  if (
    ["=", "+", "-", "@"].includes(text[first]) ||
    (text.length > 0 && text.charCodeAt(0) < 32)
  ) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

export function ipamCsv(inventory: IpamInventory): string {
  const rows: (string | number)[][] = [
    ["Type", "Site", "Équipement", "Élément", "Adresse", "Préfixe", "Détail"],
  ];
  for (const a of inventory.addresses)
    rows.push([
      a.source,
      a.site,
      a.device,
      a.interface,
      a.address,
      a.prefix,
      a.enabled ? "Activé" : "Désactivé",
    ]);
  for (const s of inventory.subnets)
    rows.push([s.source, s.site, "", s.name, s.network, s.prefix, ""]);
  for (const p of inventory.pools)
    rows.push([
      "DHCP",
      p.site,
      p.device,
      p.name,
      p.network,
      p.prefix,
      `${p.first} - ${p.last}`,
    ]);
  for (const i of inventory.issues)
    rows.push([i.severity, i.site, "", "", "", "", i.message]);
  return (
    rows.map((row) => row.map(escapeCsvCell).join(",")).join("\r\n") + "\r\n"
  );
}
