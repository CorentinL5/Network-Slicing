import { strToU8, zipSync } from "fflate";
import type { Configuration } from "./model.ts";
import { createConfigurationFiles } from "./configurations.ts";
import { generateProjectReport } from "./report.ts";
import { exportProject, importProject, type Project } from "./projects.ts";
import { projectRevision, sha256 } from "./revision.ts";

/** Build all deliverables from one detached and validated design snapshot. */
export async function createDeploymentDossier(configs: Configuration[], project: Project) {
  const snapshot = importProject(exportProject(project));
  const { files, edited } = createConfigurationFiles(configs, snapshot);
  const generatedAt = new Date();
  const revision = await projectRevision(snapshot);
  files["DOSSIER.pdf"] = await generateProjectReport(snapshot, generatedAt, edited);
  const entries = await Promise.all(Object.entries(files).map(async ([name, bytes]) => ({
    name, sha256: await sha256(bytes), modified: edited.includes(name),
  })));
  files["MANIFESTE.json"] = strToU8(JSON.stringify({
    version: 1,
    project: snapshot.name,
    generatedAt: generatedAt.toISOString(),
    projectRevision: revision,
    status: "preparation-a-qualifier",
    files: entries,
  }, null, 2));
  return zipSync(files);
}
