import { zipSync, strToU8 } from "fflate";
import type { Configuration, Device } from "./model.ts";
import { subnetMask } from "./model.ts";
import { buildIpamInventory } from "./ipam.ts";
import { parseIpv6, parseIpv6Cidr, ipv6Network } from "./ipv6.ts";
import { buildDeploymentDependencies, type DeploymentDependency } from "./deploymentDependencies.ts";
import { summarizePhysical } from "./physical.ts";
import { qualificationMatrix } from "./qualification.ts";
import { assessDeviceCompatibility } from "../vendors/capabilities.ts";
import { ensureAdvancedSupport } from "./validation.ts";
import { exportProject, type Project, type Topology } from "./projects.ts";
import { vendors } from "../vendors/index.ts";
import { verificationCommands } from "./verification.ts";
import { siteFor, sitesOf, auditTopology } from "./audit.ts";

const configurationFilename = /^[a-zA-Z][a-zA-Z0-9_-]*\.[a-zA-Z0-9]+$/;

function clientConfig(device: Device): Configuration {
  if (!/^[a-zA-Z][a-zA-Z0-9-]{0,62}$/.test(device.hostname))
    throw new Error("Nom de poste invalide.");
  const lines = [
    `# Poste ${device.hostname}`,
    "",
    "Configurer les propriétés réseau du système :",
  ];
  for (const port of device.ports) {
    lines.push(
      `\n## ${port.name}`,
      `Interface : ${port.enabled ? "active" : "désactivée"}`,
    );
    if (port.dhcp) lines.push("Adresse et passerelle : automatiques (DHCP).");
    else if (port.address)
      lines.push(
        `IPv4 : ${port.address}`,
        `Masque : ${subnetMask(port.prefix)}`,
        `Passerelle : ${port.gateway || "non définie"}`,
      );
    else lines.push("Adresse IPv4 non définie.");
    if (port.ipv6Gateway && !port.ipv6) throw new Error("Configurez l’adresse IPv6 avant la passerelle.");
    if (port.ipv6) {
      const address = parseIpv6Cidr(port.ipv6);
      lines.push(`IPv6 statique : ${port.ipv6}`);
      if (port.ipv6Gateway) {
        const gateway = parseIpv6(port.ipv6Gateway);
        if (gateway === 0n || gateway === address.address || (gateway >> 120n) === 255n || ipv6Network(gateway, address.prefix) !== address.network)
          throw new Error("Passerelle IPv6 invalide ou hors sous-réseau.");
        lines.push(`Passerelle IPv6 : ${port.ipv6Gateway}`);
      } else lines.push("Confirmez la passerelle IPv6 ou les annonces de routeur sur le système.");
    }
  }
  return {
    filename: `${device.hostname}.md`,
    text: lines.join("\n") + "\n",
    instructions:
      "Appliquez ces paramètres dans les propriétés réseau de Windows ou Linux.",
  };
}
export interface PreparationFinding {
  severity: "error" | "warning";
  message: string;
}

export interface PreparedDevice {
  id: string;
  device: Device;
  site: string;
  compatibility: ReturnType<typeof assessDeviceCompatibility>;
  configuration?: Configuration;
  prerequisites: string[];
  checks: string[];
  dependencies: DeploymentDependency[];
  stage?: number;
}

export function prepareDeployment(topology: Topology) {
  const findings: PreparationFinding[] = auditTopology(topology)
    .filter((issue) => issue.severity !== "info")
    .map((issue) => ({
      severity: issue.severity === "critical" ? "error" : "warning",
      message: [issue.device, issue.title, issue.explanation].filter(Boolean).join(" — "),
    }));
  for (const issue of buildIpamInventory(topology).issues)
    findings.push({ severity: issue.severity, message: `${issue.site} — ${issue.message}` });
  if (!topology.nodes.length)
    findings.push({ severity: "error", message: "Ajoutez un équipement réseau." });

  const graph = buildDeploymentDependencies(topology);
  const matrix = qualificationMatrix(topology);
  if (graph.unresolved.length) {
    const names = topology.nodes.filter((node) => graph.unresolved.includes(node.id)).map((node) => node.data.hostname);
    findings.push({ severity: "warning", message: `Ordre de configuration à arbitrer : ${names.join(", ")}. Des dépendances restent circulaires ou non résolues.` });
  }
  if (topology.physical) {
    for (const issue of summarizePhysical(topology).issues)
      findings.push({ severity: "warning", message: `Infrastructure physique — ${issue.message}` });
  }

  const devices: PreparedDevice[] = topology.nodes.map(({ id, data }) => {
    const compatibility = assessDeviceCompatibility(data, vendors);
    const prerequisites = [
      "Identifier les interfaces réelles et prévoir un accès de récupération.",
      ...(data.vendor === "generic-unmanaged"
        ? ["Vérifier l’alimentation et le plan de câblage. Ce switch ne configure pas les VLAN."]
        : data.kind === "switch" ? ["Identifier les liaisons montantes et les VLAN attendus."] : []),
      ...(data.kind === "router" || data.kind === "firewall"
        ? ["Préparer les réseaux raccordés et obtenir les paramètres WAN réels."] : []),
      ...(data.kind === "server" || data.kind === "nas"
        ? ["Vérifier l’adressage, la résolution DNS et les rôles nécessaires."] : []),
      ...(data.kind === "ap" ? ["Préparer le contrôleur, les VLAN et, si nécessaire, RADIUS."] : []),
      ...(data.kind === "pc" ? ["Vérifier que le réseau d’accès et le DHCP sont prêts."] : []),
    ];
    let configuration: Configuration | undefined;
    try {
      if (compatibility.status === "unsupported")
        throw new Error(compatibility.messages.join(" "));
      ensureAdvancedSupport(data);
      if (data.kind === "pc") configuration = clientConfig(data);
      else {
        const adapter = vendors[data.vendor];
        if (!adapter) throw new Error("Profil constructeur inconnu.");
        configuration = adapter.generate(data);
      }
    } catch (e) {
      findings.push({ severity: "error", message: `${data.hostname} — ${(e as Error).message}` });
    }
    if (data.kind !== "pc")
      findings.push({
        severity: "warning",
        message: `${data.hostname} — ${compatibility.messages.join(" ")}`,
      });
    return { id, device: data, site: siteFor(topology, data).name, compatibility,
      configuration, prerequisites, checks: verificationCommands(data),
      dependencies: graph.dependencies.filter((dependency) => dependency.consumer === id),
      stage: graph.stages.get(id),
    };
  });
  const filenames = new Set(["deploiement.md", "verification.md", "inventaire.md", "topologie.json", "dossier.pdf", "manifeste.json", "recette.csv", "cablage.csv", "qualification.md", "intervention.md", "dependances.csv", "matrice-flux.csv", "inventaire-ipv6.csv", "nomenclature.csv", "schema-l1.pdf", "schema-l1.svg", "schema-l2.svg", "schema-l3.svg"]);
  for (const { configuration } of devices) {
    if (!configuration) continue;
    const filename = configuration.filename.toLowerCase();
    if (!configurationFilename.test(configuration.filename) || filenames.has(filename))
      findings.push({ severity: "error", message: `Nom de fichier invalide ou en double : ${configuration.filename}` });
    filenames.add(filename);
  }
  const byId = new Map(devices.map((device) => [device.id, device]));
  return {
    devices: graph.ordered.map((id) => byId.get(id)!),
    graph,
    matrix,
    configurations: devices.flatMap((entry) => entry.configuration ? [entry.configuration] : []),
    findings,
  };
}

export function generateConfigurations(topology: Topology): Configuration[] {
  const preparation = prepareDeployment(topology);
  const errors = preparation.findings.filter((issue) => issue.severity === "error");
  if (errors.length) throw new Error(errors.map((issue) => issue.message).join("\n"));
  return preparation.configurations;
}
export function createConfigurationFiles(
  configs: Configuration[],
  project: Project,
) {
  const preparation = prepareDeployment(project.topology);
  const errors = preparation.findings.filter((issue) => issue.severity === "error");
  if (errors.length) throw new Error(errors.map((issue) => issue.message).join("\n"));
  const expected = preparation.configurations;
  const expectedByName = new Map(expected.map((config) => [config.filename, config]));
  if (configs.length !== expected.length ||
      configs.some((config) => !expectedByName.has(config.filename)))
    throw new Error("Les fichiers ne correspondent plus au projet. Régénérez les configurations.");
  const edited = new Set(configs.filter((config) =>
    config.text !== expectedByName.get(config.filename)?.text
  ).map((config) => config.filename));
  const files: Record<string, Uint8Array> = Object.create(null);
  for (const config of configs) {
    if (
      !configurationFilename.test(config.filename) ||
      files[config.filename] ||
      [
        "DEPLOIEMENT.md",
        "VERIFICATION.md",
        "INVENTAIRE.md",
        "topologie.json",
      ].includes(config.filename)
    )
      throw new Error("Nom de fichier de configuration invalide.");
    files[config.filename] = strToU8(config.text);
    const attachments = expectedByName.get(config.filename)?.attachments ?? [];
    for (const attachment of attachments) {
      const path = `candidates/${attachment.filename}`;
      if (!configurationFilename.test(attachment.filename) || files[path])
        throw new Error("Nom de fichier candidat invalide.");
      files[path] = strToU8(attachment.text);
    }
  }
  files["DEPLOIEMENT.md"] = strToU8(
    "# Configurations réseau — guide pas à pas\n\n" +
    `Projet : ${project.name}\n\n` +
    "Statut : dossier de préparation à qualifier sur le matériel réel.\n" +
    (edited.size ? "\n**Attention : fichiers modifiés manuellement, à revalider en laboratoire.** " +
      [...edited].join(", ") + "\n" : "") +
    "\n## Avant intervention\n" +
    "- Vérifier le modèle, la version, les licences et les paramètres WAN réels. Consulter les CVE applicables.\n" +
    "- Réserver un accès console ou un accès de récupération. Sauvegarder la configuration existante hors de l’équipement.\n" +
    "- Tester les changements en laboratoire et préparer une fenêtre de maintenance.\n" +
    "- Vérifier les dépendances locales : un switch administré par contrôleur peut nécessiter un serveur et un réseau de gestion déjà opérationnels.\n" +
    "\n## Points à résoudre avant mise en service\n" +
    preparation.findings.map((issue) => `- ${issue.message}`).join("\n") +
    "\n\n## Ordre de mise en service proposé\n\n" +
    preparation.devices.map((entry, index) => {
      const config = entry.configuration!;
      const output = entry.device.kind === "pc" ? "Guide poste client" :
        entry.compatibility.profile?.output === "guide" ? "Guide pratique" : "Configuration à qualifier";
      return [
        `### ${index + 1}. ${entry.device.hostname} — ${entry.site}`,
        `- Phase : ${entry.stage ?? "à arbitrer"}`,
        ...entry.dependencies.map((dependency) =>
          `- [ ] ${dependency.phase === "configuration" ? "Avant configuration" : "Avant validation"} : ${dependency.reason} — ${dependency.target}${dependency.provider ? "" : " (externe ou à identifier)"}.`,
        ),
        `- Modèle : ${entry.device.model ?? entry.device.vendor} · Version : ${entry.device.firmware ?? "à vérifier"}`,
        `- Livrable : ${config.filename} (${output}${edited.has(config.filename) ? ", modifié manuellement" : ""})`,
        ...(config.attachments ?? []).map(attachment => `- Candidat à valider séparément : candidates/${attachment.filename}.`),
        ...project.topology.edges.filter((edge) => edge.source === entry.id || edge.target === entry.id).map((edge) => {
          const outgoing = edge.source === entry.id;
          const peer = project.topology.nodes.find((node) => node.id === (outgoing ? edge.target : edge.source));
          return `- [ ] Relier ${outgoing ? edge.sourceHandle : edge.targetHandle} à ${peer?.data.hostname} / ${outgoing ? edge.targetHandle : edge.sourceHandle}.`;
        }),
        ...entry.prerequisites.map((step) => `- [ ] ${step}`),
        `- [ ] ${config.instructions ?? "Suivre la procédure du constructeur pour appliquer le fichier."}`,
        "- [ ] Contrôler chaque résultat avant de poursuivre :",
        ...entry.checks.map((check) => `  - [ ] ${check}`),
        "- En cas d’échec : arrêter les changements, conserver les résultats, utiliser l’accès de récupération et restaurer la sauvegarde selon la procédure du constructeur.",
      ].join("\n");
    }).join("\n\n") +
    "\n\n## Validation finale\n- [ ] Tester les accès autorisés et interdits, les services et les liaisons intersite.\n- [ ] Enregistrer les résultats dans VERIFICATION.md.\n- [ ] Archiver les configurations effectivement validées.\n",
  );
  files["VERIFICATION.md"] = strToU8(
    "# Contrôles de mise en service\n\n" +
      project.topology.nodes
        .map(
          (node) =>
            `## ${node.data.hostname} — ${siteFor(project.topology, node.data).name}\n\n` +
            verificationCommands(node.data)
              .map((command) => `- [ ] ${command} — Résultat : à renseigner`)
              .join("\n"),
        )
        .join("\n\n") +
      "\n\n## Audit de conception\n\n" +
      auditTopology(project.topology)
        .map(
          (issue) =>
            `- ${issue.severity.toUpperCase()} ${issue.device ?? ""} — ${issue.title}: ${issue.explanation}`,
        )
        .join("\n"),
  );
  files["INVENTAIRE.md"] = strToU8(
    "# Plan et inventaire\n\n" +
      sitesOf(project.topology)
        .map(
          (site) =>
            `## ${site.name}\nRéseau prévu : ${site.network ? `${site.network}/${site.prefix}` : "non défini"}\n\n` +
            project.topology.nodes
              .filter(
                (node) => siteFor(project.topology, node.data).id === site.id,
              )
              .map(
                (node) =>
                  `- ${node.data.hostname} · ${node.data.model ?? node.data.vendor} · ${node.data.firmware ?? "version inconnue"}`,
              )
              .join("\n"),
        )
        .join("\n\n") +
      "\n\n## Sous-réseaux\n\n" +
      (project.topology.plan ?? [])
        .map(
          (subnet) =>
            `- ${subnet.name}: ${subnet.network}/${subnet.prefix}, ${subnet.first} – ${subnet.last}`,
        )
        .join("\n"),
  );
  files["topologie.json"] = strToU8(exportProject(project));
  return { files, edited: [...edited], preparation };
}

export function createConfigurationArchive(
  configs: Configuration[],
  project: Project,
): Uint8Array {
  return zipSync(createConfigurationFiles(configs, project).files);
}
