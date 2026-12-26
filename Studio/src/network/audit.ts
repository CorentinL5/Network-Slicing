import { auditInteroperability } from "./interop.ts";
import { auditPolicyCoverage } from "./policyAudit.ts";
import { ipv4ToNumber, type Device } from "./model.ts";
import { type Topology, type Site } from "./projects.ts";
import { diagnose } from "./simulation.ts";
import { contains, validateNetwork } from "./validation.ts";
export interface AuditFinding {
  severity: "critical" | "warning" | "info";
  title: string;
  explanation: string;
  device?: string;
}
export const defaultSite: Site = {
  id: "site-default",
  name: "Site principal",
  network: "",
  prefix: 24,
};
export function sitesOf(topology: Topology): Site[] {
  return topology.sites?.length ? topology.sites : [defaultSite];
}
export function siteFor(topology: Topology, device: Device): Site {
  const sites = sitesOf(topology);
  return sites.find((site) => site.id === device.siteId) ?? sites[0];
}
function range(network: string, prefix: number) {
  validateNetwork(network, prefix);
  const start = ipv4ToNumber(network);
  return [start, start + 2 ** (32 - prefix)] as const;
}
export function auditTopology(topology: Topology): AuditFinding[] {
  const findings: AuditFinding[] = diagnose(topology).map((issue) => ({
    severity: issue.severity === "error" ? "critical" : "warning",
    title: "Cohérence réseau",
    explanation: issue.message,
  }));
  findings.push(...auditInteroperability(topology));
  findings.push(...auditPolicyCoverage(topology));
  const push = (
    severity: AuditFinding["severity"],
    title: string,
    explanation: string,
    device?: string,
  ) => findings.push({ severity, title, explanation, device });
  const sites = sitesOf(topology),
    ranges: { name: string; start: number; end: number }[] = [];
  for (const site of sites) {
    if (!site.network) continue;
    try {
      const [start, end] = range(site.network, site.prefix);
      for (const existing of ranges)
        if (start < existing.end && existing.start < end)
          push(
            "critical",
            "Chevauchement des sites",
            `${site.name} et ${existing.name} utilisent des plages IPv4 qui se recouvrent. Attribuez des réseaux différents.`,
          );
      ranges.push({ name: site.name, start, end });
    } catch (e) {
      push(
        "critical",
        "Réseau de site invalide",
        `${site.name} : ${(e as Error).message}`,
      );
    }
  }
  for (const link of topology.siteLinks ?? []) {
    const a = topology.nodes.find((n) => n.id === link.source),
      b = topology.nodes.find((n) => n.id === link.target);
    if (!a || !b) {
      push(
        "critical",
        "Liaison intersite invalide",
        "Une passerelle est absente.",
      );
      continue;
    }
    if (siteFor(topology, a.data).id === siteFor(topology, b.data).id)
      push(
        "warning",
        "Liaison intersite locale",
        "Les deux passerelles sont dans le même site.",
      );
    if (
      link.transport === "vpn" &&
      (!a.data.firewall?.vpn.length || !b.data.firewall?.vpn.length)
    )
      push(
        "warning",
        "VPN à configurer",
        `Complétez les paramètres du tunnel aux deux extrémités ${a.data.hostname} et ${b.data.hostname}.`,
      );
  }
  for (const { data: d } of topology.nodes) {
    const name = d.hostname,
      site = siteFor(topology, d);
    if (d.kind !== "pc" && !d.firmware)
      push(
        "warning",
        "Version inconnue",
        "Renseignez le système et la version exacte avant une recherche de CVE.",
        name,
      );
    for (const port of d.ports) {
      if (
        port.zone === "wan" &&
        port.address &&
        /^(192\.0\.2\.|198\.51\.100\.|203\.0\.113\.)/.test(port.address)
      )
        push(
          "warning",
          "Adresse WAN d’exemple",
          `${port.address} appartient à un réseau réservé à la documentation. Remplacez-le par l’adresse et la passerelle communiquées par votre opérateur.`,
          name,
        );
      if (port.zone === "wan" && port.enabled && d.services?.snmp)
        push(
          "warning",
          "Supervision et WAN",
          "Vérifiez que SNMP est accessible uniquement depuis le réseau de gestion et le collecteur autorisé.",
          name,
        );
      if (port.address && site.network && port.zone !== "wan")
        try {
          if (
            !contains(
              { address: site.network, prefix: site.prefix },
              port.address,
            )
          )
            push(
              "warning",
              "Adresse hors plan de site",
              `${port.name} (${port.address}) n’appartient pas à ${site.name}. Vérifiez les réseaux de transit.`,
              name,
            );
        } catch {
          /* input already checked */
        }
    }
    if (d.kind === "firewall") {
      const policies = d.firewall?.policies ?? [];
      if (!policies.length)
        push(
          "warning",
          "Politique de pare-feu absente",
          "Définissez explicitement les flux autorisés. Les autres flux doivent être bloqués.",
          name,
        );
      for (const rule of policies.filter((p) => p.action === "accept")) {
        if (
          rule.services.some((s) => s.toUpperCase() === "ALL") &&
          rule.source.toLowerCase() === "all" &&
          rule.destination.toLowerCase() === "all"
        )
          push(
            "warning",
            "Règle trop large",
            `${rule.name} autorise tous les services entre tous les objets. Limitez les services et adresses au besoin.`,
            name,
          );
        if (
          rule.from !== rule.to &&
          d.ports.some((p) => p.name === rule.from && p.zone === "wan") &&
          d.ports.some((p) => p.name === rule.to && p.zone === "lan")
        )
          push(
            "critical",
            "Flux WAN vers LAN",
            `${rule.name} permet une entrée Internet vers le réseau interne. Vérifiez la destination et préférez une zone DMZ.`,
            name,
          );
      }
      if (
        d.ports.some((p) => p.zone === "dmz") &&
        !policies.some(
          (p) =>
            p.action === "accept" &&
            d.ports.some((port) => port.zone === "dmz" && port.name === p.to),
        )
      )
        push(
          "info",
          "DMZ isolée",
          "Aucun flux entrant explicite n’est configuré vers la DMZ.",
          name,
        );
    }
    for (const ssid of d.ssids ?? []) {
      if (!ssid.security)
        push(
          "warning",
          "Sécurité Wi-Fi à préciser",
          `Choisissez WPA2/WPA3 pour ${ssid.name}.`,
          name,
        );
      if (ssid.security?.endsWith("enterprise") && !ssid.radius)
        push(
          "critical",
          "RADIUS manquant",
          `Le SSID ${ssid.name} requiert un serveur RADIUS.`,
          name,
        );
      if (
        ssid.security?.endsWith("enterprise") &&
        ssid.radius &&
        !topology.nodes.some(
          (n) =>
            n.data.services?.radius &&
            n.data.ports.some((p) => p.address === ssid.radius),
        )
      )
        push(
          "warning",
          "Serveur RADIUS externe ou absent",
          `${ssid.name} utilise ${ssid.radius}. Confirmez que le serveur répond et autorise cette borne.`,
          name,
        );
      if (ssid.guest && ssid.vlan === 1)
        push(
          "warning",
          "Invités sur VLAN par défaut",
          `Attribuez à ${ssid.name} un VLAN isolé.`,
          name,
        );
    }
    for (const relay of d.firewall?.relays ?? []) {
      if (
        !topology.nodes.some(
          (n) =>
            n.data.ports.some((p) => p.address === relay.server) &&
            n.data.dhcpPools?.length,
        )
      )
        push(
          "warning",
          "Relais DHCP",
          "Le serveur DHCP correspondant au relais n’est pas défini dans le projet.",
          name,
        );
    }
  }
  const pools = topology.nodes.flatMap((node) =>
    (node.data.dhcpPools ?? []).map((pool) => ({
      name: node.data.hostname,
      pool,
    })),
  );
  for (const [index, a] of pools.entries())
    for (const b of pools.slice(index + 1)) {
      if (a.name === b.name) continue;
      try {
        if (
          contains(a.pool, b.pool.address) ||
          contains(b.pool, a.pool.address)
        )
          push(
            "warning",
            "Pools DHCP de réseaux communs",
            `${a.name} et ${b.name} distribuent des adresses sur des réseaux qui se recouvrent. Vérifiez le relais ou la configuration de redondance DHCP.`,
          );
      } catch {
        /* validation already reports invalid pools */
      }
    }
  return findings;
}
export function inspectConfiguration(text: string): AuditFinding[] {
  const checks: [RegExp, AuditFinding["severity"], string, string][] = [
    [
      /^\s*access-list\s+\d+\s+permit\s+any\b/im,
      "warning",
      "ACL très permissive",
      "Vérifiez que cette règle est limitée aux réseaux nécessaires.",
    ],
    [
      /^\s*permit\s+ip\s+any\s+any\b/im,
      "warning",
      "Tous les flux IP autorisés",
      "Limitez les adresses et les protocoles autorisés.",
    ],
    [
      /^\s*transport input[^\n]*\btelnet\b/im,
      "critical",
      "Telnet actif",
      "Préférez SSH, qui protège les sessions d’administration.",
    ],
    [
      /^\s*snmp-server community\b/im,
      "warning",
      "SNMP communautaire",
      "Privilégiez SNMPv3 authPriv et une adresse de supervision restreinte.",
    ],
    [
      /^\s*set allowaccess[^\n]*\btelnet\b/im,
      "critical",
      "Telnet FortiGate",
      "Retirez l’accès administratif Telnet et utilisez SSH sur le réseau de gestion.",
    ],
    [
      /^\s*ip http server\s*$/im,
      "warning",
      "HTTP administratif actif",
      "Utilisez HTTPS ou SSH selon le besoin.",
    ],
    [
      /^\s*set security-level no-auth-no-priv\s*$/im,
      "warning",
      "SNMPv3 sans protection",
      "Configurez l’authentification et le chiffrement (authPriv).",
    ],
  ];
  const findings = checks.flatMap(([pattern, severity, title, explanation]) =>
    pattern.test(text) ? [{ severity, title, explanation }] : [],
  );
  const policy = text.match(
    /^\s*config firewall policy\s*$([\s\S]*?)^\s*end\s*$/im,
  )?.[1];
  if (
    policy
      ?.split(/^\s*edit\s+\d+\s*$/im)
      .some(
        (block) =>
          /^\s*set action accept\s*$/im.test(block) &&
          /^\s*set service\s+"?ALL"?\s*$/im.test(block),
      )
  )
    findings.push({
      severity: "warning",
      title: "Tous les services FortiGate",
      explanation:
        "Une politique d’acceptation autorise tous les services. Limitez les flux aux besoins.",
    });
  return findings;
}
