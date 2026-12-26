import { assessDeviceCompatibility, type Capability, type CapabilityMode } from "../vendors/capabilities.ts";
import { vendors } from "../vendors/index.ts";
import type { Device } from "./model.ts";
import type { Topology } from "./projects.ts";
import { summarizePhysical } from "./physical.ts";
import { buildDeploymentDependencies } from "./deploymentDependencies.ts";
import { parseIpv6Cidr } from "./ipv6.ts";
import { flowTestBlockers } from "./acceptanceTests.ts";

export const capabilityLabels: Record<Capability, string> = {
  ipv4: "Adressage IPv4", vlan: "VLAN", trunk: "Trunk", interVlan: "Routage inter-VLAN",
  staticRoutes: "Routes statiques", dhcp: "DHCP", ospf: "OSPF", acl: "ACL",
  nat: "NAT", stp: "STP", lag: "Agrégation de liens", ipv6: "IPv6", bgp: "BGP",
  vrrp: "VRRP", wifi: "Wi-Fi", firewall: "Pare-feu", vpn: "VPN", dns: "DNS",
  ad: "Active Directory", radius: "RADIUS", ntp: "NTP", snmp: "SNMPv3", syslog: "Syslog",
  vrf: "VRF Lite", sdwan: "SD-WAN", dhcpv6: "DHCPv6 / RA",
};

export type QualificationMode = "lab" | "intervention";
export interface TestEvidence {
  model: string;
  version: string;
  reference: string;
  passed: boolean;
  fieldTest?: { testedAt: string; positive: string; negative: string; recovery: string };
}
export interface DossierQualification {
  mode: QualificationMode;
  revision?: string;
  evidence?: Record<string, TestEvidence>;
}

function requestedCapabilities(device: Device): Capability[] {
  const enabled = device.ports.filter((port) => port.enabled);
  const services = device.services;
  const firewall = device.firewall;
  const requested: Partial<Record<Capability, boolean>> = {
    ipv4: Boolean(device.management?.address || enabled.some((p) => p.address || p.dhcp)),
    vlan: device.vlans.length > 0,
    trunk: enabled.some((p) => p.mode === "trunk"),
    interVlan: enabled.some((p) => Boolean(p.subinterfaces?.length)),
    staticRoutes: Boolean(device.routes?.length || device.ipv6Routes?.length),
    dhcp: Boolean(device.dhcpPools?.length || services?.dhcp || firewall?.relays.length || enabled.some((p) => p.dhcpRelay)),
    ospf: Boolean(device.ospf),
    acl: Boolean(device.acls?.length || enabled.some((p) => p.aclIn)),
    nat: Boolean(device.nat || firewall?.policies.some((p) => p.nat)),
    stp: Boolean(device.stp || enabled.some((p) => p.portfast)),
    lag: Boolean(device.bundles?.length),
    ipv6: Boolean(device.ipv6Routes?.length) || enabled.some((p) => Boolean(p.ipv6)),
    bgp: Boolean(device.bgp),
    vrrp: Boolean(device.vrrp?.length),
    wifi: Boolean(device.ssids?.length),
    firewall: Boolean(firewall?.objects.length || firewall?.policies.length || firewall?.vips.length),
    vpn: Boolean(firewall?.vpn.length),
    vrf: Boolean(device.routes?.some(route => route.vrf) || enabled.some(port => port.vrf)),
    sdwan: Boolean(firewall?.sdwan),
    dhcpv6: enabled.some(port => Boolean(port.ipv6Advertisement)),
    dns: Boolean(services?.dns),
    ad: Boolean(services?.ad),
    radius: Boolean(services?.radius),
    ntp: Boolean(services?.ntp),
    snmp: Boolean(services?.snmp),
    syslog: Boolean(services?.syslog),
  };
  return (Object.keys(requested) as Capability[]).filter((key) => requested[key]);
}

export function qualificationForDevice(id: string, data: Device) {
  const compatibility = assessDeviceCompatibility(data, vendors);
  const features = requestedCapabilities(data).map((capability) => {
    const mode: CapabilityMode | "undocumented" = data.kind === "pc" && (capability === "ipv4" || capability === "ipv6")
      ? "guided"
      : compatibility.profile?.features[capability] ?? "undocumented";
    return { capability, label: capabilityLabels[capability], mode };
  });
  return {
    id,
    hostname: data.hostname,
    model: data.model || "Profil non précisé",
    version: data.firmware || "",
    status: compatibility.status,
    versionStatus: compatibility.versionStatus,
    output: data.kind === "pc" ? "guide" : compatibility.profile?.output ?? "none",
    note: compatibility.profile?.note ?? compatibility.messages.join(" "),
    features,
  };
}

export function qualificationMatrix(topology: Topology) {
  return topology.nodes.map(({ id, data }) => qualificationForDevice(id, data));
}
export type QualificationEntry = ReturnType<typeof qualificationMatrix>[number];

export const versionLabels = {
  missing: "Version à renseigner",
  target: "Famille cible déclarée",
  outside: "Version hors périmètre",
  unchecked: "Version déclarée par l’utilisateur, à vérifier",
} as const;

export const coverageLabels = {
  generated: "Génération déclarée",
  guided: "Procédure guidée",
  undocumented: "Couverture à confirmer",
} as const;

export function isDocumentaryAddress(value: string) {
  return /^(192\.0\.2\.|198\.51\.100\.|203\.0\.113\.)/.test(value);
}

function validEvidenceField(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 &&
    value.length <= 120 && [...value].every((character) => character.charCodeAt(0) >= 32);
}

/** Intervention reports require traceable, self-declared field/lab checks. Software cannot verify physical evidence. */
export function interventionEvidenceBlockers(
  matrix: QualificationEntry[],
  evidence: Record<string, TestEvidence> = {},
): string[] {
  const messages: string[] = [];
  for (const entry of matrix) {
    const supplied = Object.hasOwn(evidence, entry.id) ? evidence[entry.id] : undefined;
    if (entry.status === "unsupported" || entry.status === "unknown")
      messages.push(`${entry.hostname} — profil non pris en charge ou non identifié.`);
    if (!entry.version.trim())
      messages.push(`${entry.hostname} — renseignez la version du système dans le projet.`);
    if (!supplied || supplied.passed !== true || !validEvidenceField(supplied.model) ||
        !validEvidenceField(supplied.version) || !validEvidenceField(supplied.reference)) {
      messages.push(`${entry.hostname} — confirmez le modèle réel, la version et la référence du test réussi.`);
      continue;
    }
    if (!supplied.fieldTest || !Number.isFinite(Date.parse(supplied.fieldTest.testedAt)) ||
        [supplied.fieldTest.positive, supplied.fieldTest.negative, supplied.fieldTest.recovery].some(value =>
          typeof value !== "string" || !value.trim() || value.length > 500 || [...value].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)))
      messages.push(`${entry.hostname} — complétez les résultats positifs, négatifs et le retour arrière.`);
    if (supplied.version.trim() !== entry.version.trim())
      messages.push(`${entry.hostname} — version testée différente de la version du projet.`);
    if (entry.status === "declared" && supplied.model.trim() !== entry.model.trim())
      messages.push(`${entry.hostname} — modèle testé différent du profil déclaré.`);
  }
  return messages;
}

export function interventionDesignBlockers(topology: Topology, graph = buildDeploymentDependencies(topology)): string[] {
  const messages: string[] = flowTestBlockers(topology);
  if (graph.unresolved.length)
    messages.push("Arbitrez les dépendances circulaires ou non résolues avant l’intervention.");
  const physicalBlockers = new Set(["rack-bounds", "rack-overlap", "medium", "poe-port", "poe-budget"]);
  if (topology.physical)
    for (const issue of summarizePhysical(topology).issues)
      if (physicalBlockers.has(issue.code)) messages.push(`Infrastructure physique — ${issue.message}`);
  for (const { data } of topology.nodes) {
    const addresses = [
      ...data.ports.filter((port) => port.enabled).flatMap((port) => [port.address, port.gateway ?? ""]),
      ...(data.routes ?? []).map((route) => route.nextHop),
      ...(data.firewall?.vpn ?? []).map((tunnel) => tunnel.remoteGateway),
      ...(data.firewall?.vips ?? []).map((vip) => vip.externalIp),
    ];
    const documentationIpv6 = data.ports.some((port) => {
      if (!port.enabled || !port.ipv6) return false;
      try {
        const { address } = parseIpv6Cidr(port.ipv6);
        return (address >> 96n) === 0x20010db8n || (address >> 108n) === 0x3fff0n;
      } catch { return false; }
    });
    if (addresses.some(isDocumentaryAddress) || documentationIpv6)
      messages.push(`${data.hostname} — remplacez les adresses réservées à la documentation par les paramètres réels.`);
  }
  return messages;
}

export function interventionBlockers(
  topology: Topology,
  evidence: Record<string, TestEvidence> = {},
): string[] {
  return [
    ...interventionEvidenceBlockers(qualificationMatrix(topology), evidence),
    ...interventionDesignBlockers(topology),
  ];
}
