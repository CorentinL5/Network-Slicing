import { inventoryFiles } from "./inventoryExport.ts";
import { readDossierDetails } from "./dossierDetails.ts";
import { strToU8, zipSync } from "fflate";
import type { Configuration } from "./model.ts";
import { createConfigurationFiles } from "./configurations.ts";
import { generateProjectReport } from "./report.ts";
import { exportProject, importProject, type Project } from "./projects.ts";
import { projectRevision, sha256 } from "./revision.ts";
import { commissioningFiles } from "./commissioningFiles.ts";
import { interventionBlockers, type DossierQualification } from "./qualification.ts";
import { buildDiagram, diagramSvg } from "./diagrams.ts";
import { diagramPdf } from "./diagramPdf.ts";
import { policyCsv } from "./flowPolicies.ts";
import { ipv6Inventory } from "./ipv6.ts";
import { escapeCsvCell } from "./ipam.ts";
import { materialSchedule } from "./billOfMaterials.ts";
import { flowTestCsv, serviceDependencyCsv } from "./acceptanceTests.ts";
import { qualificationCsv } from "./qualificationCsv.ts";
import { exportFieldEvidence } from "./fieldEvidence.ts";
import { validateLabEvidence, type LabEvidence } from "./labEvidence.ts";

/** Build all deliverables from one detached and validated design snapshot. */
export async function createDeploymentDossier(
  configs: Configuration[],
  project: Project,
  qualification: DossierQualification = { mode: "lab" },
  labEvidence: LabEvidence[] = [],
) {
  const snapshot = importProject(exportProject(project));
  const { files, edited, preparation } = createConfigurationFiles(configs, snapshot);
  const generatedAt = new Date();
  const revision = await projectRevision(snapshot);
  if (qualification.mode === "intervention") {
    if (qualification.revision !== revision)
      throw new Error("Les essais déclarés correspondent à une autre révision du projet.");
    if (edited.length)
      throw new Error("Fichiers modifiés manuellement : préparez un nouveau dossier de laboratoire.");
    const blockers = interventionBlockers(snapshot.topology, qualification.evidence);
    if (blockers.length) throw new Error(blockers.join("\n"));
  }
  Object.assign(files, commissioningFiles(snapshot, preparation.devices, preparation.matrix, qualification, revision));
  const physical = buildDiagram(snapshot, "physical");
  files["SCHEMA-L1.svg"] = strToU8(diagramSvg(physical));
  files["SCHEMA-L2.svg"] = strToU8(diagramSvg(buildDiagram(snapshot, "switching")));
  files["SCHEMA-L3.svg"] = strToU8(diagramSvg(buildDiagram(snapshot, "routing")));
  files["SCHEMA-L1.pdf"] = await diagramPdf(physical, "A3");
  files["MATRICE-FLUX.csv"] = strToU8(policyCsv(snapshot.topology));
  if (snapshot.topology.flowTests?.length) files["RECETTE-FLUX.csv"] = strToU8(flowTestCsv(snapshot.topology));
  files["DEPENDANCES-SERVICES.csv"] = strToU8(serviceDependencyCsv(snapshot.topology));
  if (qualification.evidence && Object.keys(qualification.evidence).length) files["RECETTE-MATERIEL.json"] = strToU8(await exportFieldEvidence(snapshot, qualification.evidence));
  const engines = new Set<string>();
  for (const evidence of labEvidence) {
    const checked = await validateLabEvidence(evidence, snapshot, revision);
    const engine = checked.report.engine;
    if (engines.has(engine)) throw new Error("Rapport de laboratoire en double.");
    engines.add(engine);
    files[`laboratoire/${engine}-manifest.json`] = strToU8(checked.manifest);
    files[`laboratoire/${engine}-report.json`] = strToU8(JSON.stringify(checked.report, null, 2));
  }
  files["QUALIFICATION.csv"] = strToU8(await qualificationCsv(snapshot, labEvidence.map(item => item.report), qualification.evidence));
  if (engines.size) files["laboratoire/README.md"] = strToU8("# Résultats externes déclarés\n\nLes rapports sont liés à la révision du projet et au manifeste d’entrée. Batfish indique l’état d’analyse, Containerlab l’état des conteneurs. Ces rapports ne certifient pas les flux ni le matériel.\n" + (edited.length ? "Les configurations modifiées manuellement dans ce dossier ne sont pas couvertes par ces résultats.\n" : ""));
  const materials = materialSchedule(snapshot.topology);
  const materialRows = [["Category", "Description", "Quantity"],
    ...materials.lines.map((line) => [line.category, line.description, String(line.quantity)])];
  files["NOMENCLATURE.csv"] = strToU8(materialRows.map((row) => row.map(escapeCsvCell).join(",")).join("\r\n") + "\r\n");
  const ipv6Rows = [
    ["Device", "Interface", "IPv6", "Network", "Enabled", "Issue"],
    ...ipv6Inventory(snapshot.topology).map((entry) => [
      entry.device, entry.port, entry.cidr, entry.network ?? "", entry.enabled ? "Yes" : "No",
      entry.error ?? entry.duplicate ?? "",
    ]),
  ];
  files["INVENTAIRE-IPV6.csv"] = strToU8(ipv6Rows.map((row) => row.map(escapeCsvCell).join(",")).join("\r\n") + "\r\n");
  files["DOSSIER.pdf"] = await generateProjectReport(snapshot, generatedAt, edited, qualification);
  for (const [name, contents] of Object.entries(inventoryFiles(snapshot.topology)))
    files["inventory/" + name] = strToU8(contents);
  const dossier = readDossierDetails(snapshot.dossier);
  if (dossier) {
    files["INFORMATIONS-CLIENT.json"] = strToU8(JSON.stringify({
      source: "user-declared-project-metadata",
      projectRevision: revision,
      generatedAt: generatedAt.toISOString(),
      details: dossier,
    }, null, 2));
  }
  const entries = await Promise.all(Object.entries(files).map(async ([name, bytes]) => ({
    name, sha256: await sha256(bytes), modified: edited.includes(name),
  })));
  files["MANIFESTE.json"] = strToU8(JSON.stringify({
    version: 1,
    project: snapshot.name,
    generatedAt: generatedAt.toISOString(),
    projectRevision: revision,
    status: qualification.mode === "intervention" ? "intervention-essais-declares" : "laboratoire-a-qualifier",
    mode: qualification.mode,
    files: entries,
  }, null, 2));
  return zipSync(files);
}
