import { strToU8, zipSync } from "fflate";
import { siteFor, sitesOf } from "./audit.ts";
import { escapeCsvCell } from "./ipam.ts";
import type { Topology } from "./projects.ts";

type Cell = string | number | boolean;

function csv(rows: Cell[][]) {
  return rows.map(row => row.map(value => escapeCsvCell(typeof value === "boolean" ? String(value) : value)).join(",")).join("\r\n") + "\r\n";
}

/** Export only explicitly selected design fields. Never serialize complete device objects. */
export function inventoryFiles(topology: Topology): Record<string, string> {
  const devices: Cell[][] = [["Device ID", "Site", "Hostname", "Vendor", "Kind", "Model", "Firmware", "Rack", "Bottom U", "Height U", "Power W"]];
  const ports: Cell[][] = [["Device ID", "Device", "Port", "Mode", "Enabled", "Access VLAN", "Native VLAN", "Allowed VLANs", "Zone", "Media", "PoE max W", "Draw W"]];
  const addresses: Cell[][] = [["Site", "Device ID", "Device", "Interface", "Source", "Family", "Address", "Prefix", "Enabled", "Gateway"]];
  const vlans: Cell[][] = [["Site", "Device ID", "Device", "VLAN ID", "Name"]];
  const links: Cell[][] = [["Link ID", "Type", "Source ID", "Source", "Source port", "Target ID", "Target", "Target port", "Transport"]];
  const sites: Cell[][] = [["Site ID", "Site", "IPv4 network", "Prefix"]];
  const subnets: Cell[][] = [["Name", "Network", "Prefix", "Hosts", "First", "Last", "Broadcast"]];
  const racks: Cell[][] = [["Rack ID", "Rack", "Site ID", "Size U"]];
  const assets: Cell[][] = [["Asset ID", "Name", "Kind", "Rack ID", "Bottom U", "Height U"]];
  const nodes = new Map(topology.nodes.map(node => [node.id, node.data]));
  const physical = topology.physical;
  const placements = new Map(physical?.placements.map(item => [item.nodeId, item]) ?? []);
  const rackNames = new Map(physical?.racks.map(item => [item.id, item.name]) ?? []);
  const power = new Map(physical?.power.map(item => [item.nodeId, item.watts]) ?? []);
  const portProfiles = new Map(physical?.ports.map(item => [JSON.stringify([item.nodeId, item.port]), item]) ?? []);
  const cables = new Map(physical?.cables.map(item => [item.edgeId, item.medium]) ?? []);
  for (const { id, data: device } of topology.nodes) {
    const site = siteFor(topology, device).name;
    const placement = placements.get(id);
    devices.push([id, site, device.hostname, device.vendor, device.kind, device.model ?? "", device.firmware ?? "",
      placement ? rackNames.get(placement.rackId) ?? "" : "", placement?.bottomU ?? "", placement?.heightU ?? "", power.get(id) ?? ""]);
    if (device.management?.address) {
      const m = device.management;
      addresses.push([site, id, device.hostname, "", "management", "IPv4", m.address, m.prefix, "", m.gateway]);
    }
    for (const port of device.ports) {
      const profile = portProfiles.get(JSON.stringify([id, port.name]));
      ports.push([id, device.hostname, port.name, port.mode, port.enabled, port.mode === "access" ? port.vlan : "",
        port.nativeVlan ?? "", port.mode === "trunk" ? port.allowedVlans : "", port.zone ?? "",
        profile?.media.join("|") ?? "", profile?.poeMaxWatts ?? "", profile?.drawWatts ?? ""]);
      if (port.address)
        addresses.push([site, id, device.hostname, port.name, "port", "IPv4", port.address, port.prefix, port.enabled, port.gateway ?? ""]);
      if (port.ipv6) {
        const separator = port.ipv6.lastIndexOf("/");
        addresses.push([site, id, device.hostname, port.name, "port", "IPv6",
          separator < 0 ? port.ipv6 : port.ipv6.slice(0, separator),
          separator < 0 ? "" : port.ipv6.slice(separator + 1), port.enabled, ""]);
      }
      for (const sub of port.subinterfaces ?? [])
        if (sub.address)
          addresses.push([site, id, device.hostname, port.name + "." + sub.vlan, "subinterface", "IPv4",
            sub.address, sub.prefix, port.enabled && sub.enabled, ""]);
    }
    for (const vlan of device.vlans)
      vlans.push([site, id, device.hostname, vlan.id, vlan.name]);
  }
  for (const edge of topology.edges)
    links.push([edge.id, "physical", edge.source, nodes.get(edge.source)?.hostname ?? "", edge.sourceHandle ?? "",
      edge.target, nodes.get(edge.target)?.hostname ?? "", edge.targetHandle ?? "", cables.get(edge.id) ?? ""]);
  for (const link of topology.siteLinks ?? [])
    links.push([link.id, "logical", link.source, nodes.get(link.source)?.hostname ?? "", "",
      link.target, nodes.get(link.target)?.hostname ?? "", "", link.transport]);
  for (const site of sitesOf(topology))
    sites.push([site.id, site.name, site.network, site.network ? site.prefix : ""]);
  for (const subnet of topology.plan ?? [])
    subnets.push([subnet.name, subnet.network, subnet.prefix, subnet.hosts, subnet.first, subnet.last, subnet.broadcast]);
  for (const rack of physical?.racks ?? [])
    racks.push([rack.id, rack.name, rack.siteId ?? "", rack.sizeU]);
  for (const asset of physical?.assets ?? [])
    assets.push([asset.id, asset.name, asset.kind, asset.rackId, asset.bottomU, asset.heightU]);
  return Object.fromEntries(Object.entries({ devices, ports, addresses, vlans, links, sites, subnets, racks, assets })
    .map(([name, rows]) => [name + ".csv", csv(rows)]));
}

export function inventoryZip(topology: Topology): Uint8Array {
  return zipSync(Object.fromEntries(Object.entries(inventoryFiles(topology))
    .map(([name, contents]) => [name, strToU8(contents)])));
}
