import { zipSync, strToU8 } from "fflate";
import type { Configuration, Device } from "./model.ts";
import { subnetMask } from "./model.ts";
import { diagnose } from "./simulation.ts";
import { ensureAdvancedSupport } from "./validation.ts";
import { exportProject, type Project, type Topology } from "./projects.ts";
import { vendors } from "../vendors/index.ts";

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
      ["DEPLOIEMENT.md", "topologie.json"].includes(config.filename)
    )
      throw new Error("Nom de fichier de configuration invalide.");
    files[config.filename] = strToU8(config.text);
  }
  files["DEPLOIEMENT.md"] = strToU8(
    "# Configurations réseau\n\nVérifiez les versions et les interfaces sur des équipements de laboratoire avant de les appliquer.\n\n" +
      configs
        .map(
          (c) =>
            `## ${c.filename}\n${c.instructions ?? "Suivez le guide du constructeur pour appliquer cette configuration ou ces instructions au profil correspondant."}`,
        )
        .join("\n\n"),
  );
  files["topologie.json"] = strToU8(exportProject(project));
  return zipSync(files);
}
