import type { Device } from "./model.ts";
import { ipv4ToNumber, subnetMask } from "./model.ts";

export const MAX_CONFIGURATION_LENGTH = 512_000;

export type ConfigurationDifference = {
  resource: string;
  setting: string;
  observed: string | null;
  desired: string;
  status: "match" | "different" | "unknown";
};

type Observation = {
  values: Map<string, string>;
  ambiguous: Set<string>;
  unsupportedLines: number;
};

function vlanList(value: string) {
  const ids = new Set<number>();
  for (const item of value.split(",")) {
    const match = /^(\d{1,4})(?:-(\d{1,4}))?$/.exec(item.trim());
    if (!match) return null;
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : start;
    if (start < 1 || end > 4094 || end < start) return null;
    for (let id = start; id <= end; id++) ids.add(id);
  }
  return [...ids].sort((a, b) => a - b).join(",");
}

function parseConfiguration(source: string): Observation {
  if (source.length > MAX_CONFIGURATION_LENGTH)
    throw new Error(
      "Configuration trop volumineuse (512 000 caractères maximum).",
    );
  const values = new Map<string, string>();
  const ambiguous = new Set<string>();
  let unsupportedLines = 0;
  let scope: string | null = null;
  let bannerDelimiter: string | null = null;
  let macro = false;
  function record(key: string, value: string) {
    if (values.has(key) && values.get(key) !== value) ambiguous.add(key);
    values.set(key, value);
  }
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (macro) {
      unsupportedLines++;
      if (line === "@") macro = false;
      continue;
    }
    if (/^macro name\b/.test(line)) {
      macro = true;
      scope = null;
      unsupportedLines++;
      continue;
    }
    if (bannerDelimiter !== null) {
      unsupportedLines++;
      if (line.includes(bannerDelimiter)) bannerDelimiter = null;
      continue;
    }
    const banner = /^banner \S+ (\^\S|\S)(.*)$/i.exec(line);
    if (banner) {
      unsupportedLines++;
      scope = null;
      if (!banner[2].includes(banner[1])) bannerDelimiter = banner[1];
      continue;
    }
    if (line === "!" || line === "exit" || line === "end") {
      scope = null;
      continue;
    }
    if (!/^\s/.test(raw)) {
      scope = null;
      const hostname = /^hostname ([a-zA-Z][a-zA-Z0-9-]{0,62})$/.exec(line);
      const port = /^interface ([A-Za-z][A-Za-z0-9/.-]{0,63})$/.exec(line);
      const vlan = /^vlan (\d{1,4})$/.exec(line);
      const ospf = /^router ospf ([1-9]\d{0,4})$/.exec(line);
      if (hostname) record("global|Nom", hostname[1]);
      else if (port) scope = port[1];
      else if (ospf && Number(ospf[1]) <= 65535) record("global|Processus OSPF", ospf[1]);
      else if (/^router ospf\b/.test(line)) {
        ambiguous.add("global|Processus OSPF");
        unsupportedLines++;
      }
      else if (vlan && Number(vlan[1]) >= 1 && Number(vlan[1]) <= 4094) {
        scope = `VLAN ${Number(vlan[1])}`;
        record(`${scope}|Présence`, "Présent");
      } else unsupportedLines++;
      continue;
    }
    if (scope?.startsWith("VLAN ")) {
      const name = /^name ([A-Za-z0-9_-]{1,32})$/.exec(line);
      if (name) record(`${scope}|Nom`, name[1]);
      else unsupportedLines++;
      continue;
    }
    if (scope) {
      const mode = /^switchport mode (access|trunk)$/.exec(line);
      const access = /^switchport access vlan (\d{1,4})$/.exec(line);
      const native = /^switchport trunk native vlan (\d{1,4})$/.exec(line);
      const allowed = /^switchport trunk allowed vlan ([0-9, -]+)$/.exec(line);
      const address =
        /^ip address (\d{1,3}(?:\.\d{1,3}){3}) (\d{1,3}(?:\.\d{1,3}){3})$/.exec(
          line,
        );
      if (mode) record(`${scope}|Mode`, mode[1]);
      else if (line === "no switchport") record(`${scope}|Mode`, "routed");
      else if (access) record(`${scope}|VLAN access`, access[1]);
      else if (native) record(`${scope}|VLAN natif`, native[1]);
      else if (allowed && vlanList(allowed[1]) !== null)
        record(`${scope}|VLAN autorisés`, vlanList(allowed[1])!);
      else if (/^switchport trunk allowed vlan\b/.test(line)) {
        ambiguous.add(`${scope}|VLAN autorisés`);
        unsupportedLines++;
      } else if (line === "shutdown" || line === "no shutdown")
        record(
          `${scope}|État administratif`,
          line === "shutdown" ? "Désactivé" : "Activé",
        );
      else if (line === "ip address dhcp") record(`${scope}|IPv4`, "DHCP");
      else if (/^ip helper-address\b/.test(line)) {
        const helper = /^ip helper-address (\d{1,3}(?:\.\d{1,3}){3})$/.exec(line);
        try {
          if (!helper || helper[1].split(".").some(part => String(Number(part)) !== part)) throw new Error();
          ipv4ToNumber(helper[1]);
          record(`${scope}|Relais DHCP`, helper[1]);
        } catch { ambiguous.add(`${scope}|Relais DHCP`); unsupportedLines++; }
      }
      else if (/^(?:no )?ip ospf \d+ area\b/.test(line)) {
        const ospf = /^ip ospf ([1-9]\d{0,4}) area (0|[1-9]\d{0,9})$/.exec(line);
        if (ospf && Number(ospf[1]) <= 65535 && Number(ospf[2]) <= 4294967295)
          record(`${scope}|Aire OSPF`, `${ospf[1]} ${ospf[2]}`);
        else { ambiguous.add(`${scope}|Aire OSPF`); unsupportedLines++; }
      }
      else if (line === "no ip address") record(`${scope}|IPv4`, "Aucune");
      else if (/^ip address\b|^no ip address\b|^ip unnumbered\b|^vrf forwarding\b|^ip vrf forwarding\b/.test(line) && !address) {
        ambiguous.add(`${scope}|IPv4`);
        if (/^(?:vrf forwarding|ip vrf forwarding)\b/.test(line)) {
          ambiguous.add(`${scope}|Relais DHCP`);
          ambiguous.add(`${scope}|Aire OSPF`);
        }
        unsupportedLines++;
      } else if (address) {
        try {
          ipv4ToNumber(address[1]);
          ipv4ToNumber(address[2]);
          record(`${scope}|IPv4`, `${address[1]} ${address[2]}`);
        } catch {
          unsupportedLines++;
        }
      } else unsupportedLines++;
    } else unsupportedLines++;
  }
  return { values, ambiguous, unsupportedLines };
}

/** Read-only comparison. Missing or ambiguous fields are deliberately unknown. */
export function reviewCiscoConfiguration(device: Device, source: string) {
  if (device.vendor !== "cisco" || !["switch", "router"].includes(device.kind))
    throw new Error(
      "La comparaison structurée est disponible pour Cisco IOS/IOS XE.",
    );
  const observation = parseConfiguration(source);
  const differences: ConfigurationDifference[] = [];
  function compare(resource: string, setting: string, desired: string) {
    const key = `${resource}|${setting}`;
    const observed = observation.ambiguous.has(key)
      ? null
      : (observation.values.get(key) ?? null);
    differences.push({
      resource,
      setting,
      observed,
      desired,
      status:
        observed === null
          ? "unknown"
          : observed === desired
            ? "match"
            : "different",
    });
  }
  compare("global", "Nom", device.hostname);
  if (device.ospf) compare("global", "Processus OSPF", String(device.ospf.process));
  for (const vlan of device.vlans) {
    compare(`VLAN ${vlan.id}`, "Présence", "Présent");
    compare(`VLAN ${vlan.id}`, "Nom", vlan.name);
  }
  for (const port of device.ports) {
    compare(
      port.name,
      "État administratif",
      port.enabled ? "Activé" : "Désactivé",
    );
    if (port.mode !== "routed" || (device.kind === "switch" && port.address)) compare(port.name, "Mode", port.mode);
    if (port.mode === "access")
      compare(port.name, "VLAN access", String(port.vlan));
    if (port.mode === "trunk") {
      const allowed = vlanList(port.allowedVlans);
      if (allowed !== null) compare(port.name, "VLAN autorisés", allowed);
      if (port.nativeVlan !== undefined)
        compare(port.name, "VLAN natif", String(port.nativeVlan));
    }
    if (port.dhcp) compare(port.name, "IPv4", "DHCP");
    else if (port.address)
      compare(port.name, "IPv4", `${port.address} ${subnetMask(port.prefix)}`);
    if (port.dhcpRelay) compare(port.name, "Relais DHCP", port.dhcpRelay);
    if (device.ospf && port.ospfArea !== undefined)
      compare(port.name, "Aire OSPF", `${device.ospf.process} ${port.ospfArea}`);
    for (const sub of port.subinterfaces ?? []) {
      const name = `${port.name}.${sub.vlan}`;
      compare(name, "État administratif", sub.enabled ? "Activé" : "Désactivé");
      if (sub.address)
        compare(name, "IPv4", `${sub.address} ${subnetMask(sub.prefix)}`);
    }
  }
  return { differences, unsupportedLines: observation.unsupportedLines };
}
