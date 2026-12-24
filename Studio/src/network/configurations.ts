import { zipSync, strToU8 } from "fflate";
import type { Configuration, Device } from "./model.ts";
import { subnetMask } from "./model.ts";
import { diagnose } from "./simulation.ts";
import { ensureAdvancedSupport } from "./validation.ts";
import { exportProject, type Project, type Topology } from "./projects.ts";
import { vendors } from "../vendors/index.ts";
import { verificationCommands } from "./verification.ts";
import { siteFor, sitesOf, auditTopology } from "./audit.ts";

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
    else lines.push("Adresse non définie.");
  }
  return {
    filename: `${device.hostname}.md`,
    text: lines.join("\n") + "\n",
    instructions:
      "Appliquez ces paramètres IPv4 dans les propriétés réseau de Windows ou Linux.",
  };
}
export function generateConfigurations(topology: Topology): Configuration[] {
  const issues = diagnose(topology).filter(
    (issue) => issue.severity === "error",
  );
  if (issues.length)
    throw new Error(issues.map((issue) => issue.message).join("\n"));
  if (!topology.nodes.length) throw new Error("Ajoutez un équipement réseau.");
  return topology.nodes.map(({ data }) => {
    try {
      if (data.kind === "pc") return clientConfig(data);
      const adapter = vendors[data.vendor];
      if (!adapter) throw new Error("Profil constructeur inconnu.");
      ensureAdvancedSupport(data);
      return adapter.generate(data);
    } catch (e) {
      throw new Error(`${data.hostname} : ${(e as Error).message}`);
    }
  });
}
export function createConfigurationArchive(
  configs: Configuration[],
  project: Project,
): Uint8Array {
  const files: Record<string, Uint8Array> = Object.create(null);
  for (const config of configs) {
    if (
      !/^[a-zA-Z][a-zA-Z0-9-]*\.[a-zA-Z0-9]+$/.test(config.filename) ||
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
  }
  files["DEPLOIEMENT.md"] = strToU8(
    "# Configurations réseau — guide pas à pas\n\n1. Identifiez les modèles et les versions réelles, puis comparez toutes les interfaces au projet. Remplacez les IP WAN d’exemple et sauvegardez chaque configuration existante.\n2. Préparez un laboratoire et une connexion console ou une solution de récupération. Configurez les switches et les liaisons physiques.\n3. Configurez les routeurs et pare-feux (adresses, routes, règles, NAT, DMZ et tunnels). Vérifiez les accès avant de poursuivre.\n4. Configurez les serveurs et installez les rôles nécessaires. En cas de redémarrage, reprenez le guide après son achèvement. Autorisez DHCP dans Active Directory si nécessaire et créez les groupes d’authentification.\n5. Configurez les points d’accès et postes clients. Saisissez les secrets directement sur le matériel ou le contrôleur. Vérifiez la séparation des invités et de la DMZ.\n6. Suivez VERIFICATION.md, enregistrez les résultats et archivez la configuration validée. En cas d’échec, utilisez la sauvegarde et la procédure de récupération de l’équipement.\n\n" +
      configs
        .map(
          (c) =>
            `## ${c.filename}\n${c.instructions ?? "Suivez le guide du constructeur pour appliquer cette configuration ou ces instructions au profil correspondant."}`,
        )
        .join("\n\n"),
  );
  files["VERIFICATION.md"] = strToU8(
    "# Contrôles de mise en service\n\n" +
      project.topology.nodes
        .map(
          (node) =>
            `## ${node.data.hostname} — ${siteFor(project.topology, node.data).name}\n\n` +
            verificationCommands(node.data)
              .map((command) => `- ${command}`)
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
  return zipSync(files);
}
