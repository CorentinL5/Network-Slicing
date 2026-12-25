import { escapeCsvCell } from "./ipam.ts";
import { siteFor } from "./audit.ts";
import type { Project } from "./projects.ts";
import type { PreparedDevice } from "./configurations.ts";
import { coverageLabels, versionLabels, type QualificationEntry, type DossierQualification } from "./qualification.ts";
import { strToU8 } from "fflate";

function csv(rows: (string | number)[][]): Uint8Array {
  return strToU8(rows.map((row) => row.map(escapeCsvCell).join(",")).join("\r\n") + "\r\n");
}

function safeMarkdown(value: string) {
  return value.replace(/[\r\n]+/g, " ").replace(/[\\`*_[\]<>|]/g, "\\$&");
}

type AcceptanceRow = [string, string, string, string, string, string, string, string];
function acceptanceRows(devices: PreparedDevice[]): AcceptanceRow[] {
  const rows: AcceptanceRow[] = [];
  for (const entry of devices) {
    const d = entry.device;
    function add(control: string, expected: string) {
      rows.push([`REC-${String(rows.length + 1).padStart(4, "0")}`, entry.site, d.hostname,
        control, expected, "À réaliser", "", ""]);
    }
    add("Consulter les avis de sécurité et CVE applicables", `Version ${d.firmware || "à renseigner"} · consigner les références, les correctifs ou la décision de traitement`);
    for (const port of d.ports) {
      const addressing = port.address ? ` · ${port.address}/${port.prefix}` : port.dhcp ? " · DHCP" : "";
      const vlan = port.mode === "trunk" ? ` · VLAN autorisés ${port.allowedVlans}` :
        port.mode === "access" && d.kind === "switch" ? ` · VLAN ${port.vlan}` : "";
      add(`Contrôler l’interface ${port.name}`, `${port.enabled ? "Activée" : "Désactivée"} · ${port.mode}${addressing}${vlan}${port.ipv6 ? " · IPv6 " + port.ipv6 : ""}`);
      for (const sub of port.subinterfaces ?? [])
        add(`Sous-interface ${port.name} VLAN ${sub.vlan}`, `${sub.address}/${sub.prefix} · ${sub.enabled ? "Activée" : "Désactivée"}`);
    }
    for (const pool of d.dhcpPools ?? [])
      add(`Obtenir un bail dans ${pool.name}`, `${pool.first} à ${pool.last} · passerelle ${pool.gateway} · DNS ${pool.dns || "à confirmer"}`);
    for (const route of d.routes ?? [])
      add("Contrôler la route statique", `${route.network}/${route.prefix} via ${route.nextHop}`);
    for (const policy of d.firewall?.policies ?? [])
      add(`Tester la règle ${policy.name}`, `${policy.action === "accept" ? "Autorisé" : "Refusé"} · ${policy.from} → ${policy.to} · ${policy.source} → ${policy.destination} · ${policy.services.join(", ")}${policy.nat ? " · NAT source prévu" : ""}`);
    for (const acl of d.acls ?? [])
      for (const rule of acl.rules)
        add(`Tester la règle ACL ${acl.name}`, `${rule.action === "permit" ? "Autorisé" : "Refusé"} · ${rule.protocol} · ${rule.source.address}/${rule.source.prefix} → ${rule.destination.address}/${rule.destination.prefix}`);
    if (d.ospf)
      add("Contrôler la convergence OSPF", `Processus ${d.ospf.process} · Router ID ${d.ospf.routerId} · adjacences et routes attendues à confirmer`);
    if (d.nat)
      add("Vérifier la traduction NAT", `${d.nat.network}/${d.nat.prefix} via ${d.nat.outside} · contrôler les traductions et les retours`);
    for (const ssid of d.ssids ?? [])
      add(`Associer un terminal au SSID ${ssid.name}`, `VLAN ${ssid.vlan} · ${ssid.security ?? "sécurité à confirmer"}${ssid.guest ? " · isolation invités" : ""}`);
    for (const dependency of entry.dependencies.filter((item) => item.phase === "verification"))
      add(dependency.reason, `${dependency.target} · contrôler la disponibilité et les droits attendus`);
    for (const command of entry.checks)
      add(command, "Résultat conforme aux paramètres du projet et à la procédure constructeur");
  }
  return rows;
}

export function commissioningFiles(
  project: Project,
  devices: PreparedDevice[],
  matrix: QualificationEntry[],
  qualification: DossierQualification,
  revision: string,
) {
  const { topology } = project;
  const nodes = new Map(topology.nodes.map((node) => [node.id, node]));
  const cables = new Map(topology.physical?.cables.map((cable) => [cable.edgeId, cable.medium]) ?? []);
  const placements = new Map(topology.physical?.placements.map((placement) => [placement.nodeId, placement]) ?? []);
  const racks = new Map(topology.physical?.racks.map((rack) => [rack.id, rack.name]) ?? []);
  function location(id: string) {
    const placement = placements.get(id);
    return placement ? `${racks.get(placement.rackId) ?? "Baie inconnue"} U${placement.bottomU}` : "À renseigner";
  }

  const cabling = csv([
    ["Liaison", "Site A", "Équipement A", "Port A", "Baie A", "Site B", "Équipement B", "Port B", "Baie B", "Support", "Étiquette", "Résultat"],
    ...topology.edges.map((edge) => {
      const a = nodes.get(edge.source), b = nodes.get(edge.target);
      return [edge.id, a ? siteFor(topology, a.data).name : "", a?.data.hostname ?? edge.source,
        edge.sourceHandle ?? "", location(edge.source), b ? siteFor(topology, b.data).name : "",
        b?.data.hostname ?? edge.target, edge.targetHandle ?? "", location(edge.target),
        cables.get(edge.id) ?? "À renseigner", "", "À réaliser"];
    }),
  ]);

  const acceptance = csv([
    ["ID", "Site", "Équipement", "Contrôle", "Résultat attendu", "Statut", "Résultat observé", "Référence de preuve"],
    ...acceptanceRows(devices),
    ...((topology.siteLinks ?? []).map((link) => [
      `INTERSITE-${link.id}`, "Intersite", `${nodes.get(link.source)?.data.hostname} → ${nodes.get(link.target)?.data.hostname}`,
      `Tester la liaison ${link.transport}`, "Confirmer le trafic autorisé, le retour et le filtrage attendu", "À réaliser", "", "",
    ])),
  ]);
  const dependencies = csv([
    ["Phase", "Équipement", "Dépendance", "Cible", "Catégorie", "État"],
    ...devices.flatMap((entry) => entry.dependencies.map((item) => [
      entry.stage ?? "À arbitrer", entry.device.hostname, item.reason, item.target,
      item.phase === "configuration" ? "Avant configuration" : "Avant validation",
      item.provider ? "Déclarée dans le projet" : "Externe ou à identifier",
    ])),
  ]);
  const qualificationText = [
    "# Qualification des profils",
    "",
    `Révision SHA-256 : ${revision}`,
    "",
    "Les capacités sont déclarées par les adaptateurs. Les essais réels doivent être effectués et consignés par le technicien.",
    "",
    ...matrix.flatMap((entry) => {
      const proof = qualification.mode === "intervention" && qualification.evidence &&
        Object.hasOwn(qualification.evidence, entry.id) ? qualification.evidence[entry.id] : undefined;
      return [
        `## ${safeMarkdown(entry.hostname)}`,
        `- Profil : ${safeMarkdown(entry.model)} · Version : ${safeMarkdown(entry.version || "inconnue")} (${versionLabels[entry.versionStatus]}) · Livrable : ${entry.output}`,
        `- ${safeMarkdown(entry.note)}`,
        ...entry.features.map((feature) => `- ${feature.label} — ${coverageLabels[feature.mode]}`),
        proof
          ? `- Essai déclaré réussi par l’opérateur : ${safeMarkdown(proof.model)} / ${safeMarkdown(proof.version)} · Référence : ${safeMarkdown(proof.reference)}`
          : "- Essai matériel : à réaliser.",
        "",
      ];
    }),
  ].join("\n");
  const intervention = [
    "# Fiche de mise en service",
    "",
    `Projet : ${safeMarkdown(project.name)}`,
    `Révision SHA-256 : ${revision}`,
    qualification.mode === "intervention"
      ? "Dossier d’intervention préparé à partir d’essais déclarés. La validation finale appartient au responsable de l’intervention."
      : "Dossier de laboratoire. Consigner les résultats avant de préparer une intervention.",
    "",
    "## Préparation",
    "- Responsable et contact : ____________________",
    "- Site(s) et fenêtre de maintenance : ____________________",
    "- Périmètre et services impactés : ____________________",
    "- Sauvegarde, accès console et procédure de récupération vérifiés : ____________________",
    "- Avis de sécurité et CVE vérifiés pour chaque version réelle : ____________________",
    "",
    "## Exécution et recette",
    "- [ ] Suivre les dépendances et l’ordre de DEPLOIEMENT.md.",
    "- [ ] Vérifier les liaisons et étiquettes dans CABLAGE.csv.",
    "- [ ] Renseigner les résultats observés et joindre les preuves dans RECETTE.csv.",
    "- [ ] Contrôler les services et accès autorisés, puis les accès qui doivent être refusés.",
    "",
    "## Arrêt et retour arrière",
    "Arrêter si un accès de gestion est perdu, si une segmentation attendue échoue, si un service critique devient indisponible ou si le matériel diffère de la version prévue.",
    "Conserver les résultats, utiliser l’accès de récupération validé et restaurer la sauvegarde de l’équipement selon la procédure constructeur. Vérifier les services restaurés avant reprise.",
    "",
    "## Décision de fin",
    "- Recette acceptée / refusée / reportée : ____________________",
    "- Anomalies restantes et responsable : ____________________",
    "- Date et visa du technicien : ____________________",
    "- Date et visa du responsable : ____________________",
  ].join("\n");
  return {
    "CABLAGE.csv": cabling,
    "RECETTE.csv": acceptance,
    "DEPENDANCES.csv": dependencies,
    "QUALIFICATION.md": strToU8(qualificationText),
    "INTERVENTION.md": strToU8(intervention),
  };
}
