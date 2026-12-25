import { strToU8, zipSync } from "fflate";
import type { Configuration } from "./model.ts";
import { createConfigurationFiles } from "./configurations.ts";
import { generateProjectReport } from "./report.ts";
import { exportProject, importProject, type Project } from "./projects.ts";
import { projectRevision, sha256 } from "./revision.ts";
import { commissioningFiles } from "./commissioningFiles.ts";
import { interventionBlockers, type DossierQualification } from "./qualification.ts";

/** Build all deliverables from one detached and validated design snapshot. */
export async function createDeploymentDossier(
  configs: Configuration[],
  project: Project,
  qualification: DossierQualification = { mode: "lab" },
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
  files["DOSSIER.pdf"] = await generateProjectReport(snapshot, generatedAt, edited, qualification);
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
