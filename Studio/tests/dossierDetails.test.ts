import { test } from "node:test";
import assert from "node:assert/strict";
import { strFromU8, unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { readDossierDetails } from "../src/network/dossierDetails.ts";
import { createProjectStore, exportProject, importProject, loadProjectStore, serializeProjectStore } from "../src/network/projects.ts";
import { projectRevision } from "../src/network/revision.ts";
import { createDeploymentDossier } from "../src/network/deploymentDossier.ts";
import { generateConfigurations } from "../src/network/configurations.ts";
import { buildTemplate, defaultsFor } from "../src/network/templates.ts";

test("client details are bounded, allowlisted and round-trip with the project", async () => {
  const clean = readDossierDetails({
    client: "  Example\u0000 Company  ",
    reference: "A".repeat(100),
    technician: 123,
    scope: "First line\nSecond line",
    password: "discard",
  });
  assert.deepEqual(clean, { client: "Example Company", reference: "A".repeat(80), scope: "First line\nSecond line" });
  assert.equal(readDossierDetails({ client: "  ", unknown: "discard" }), undefined);
  const store = createProjectStore(buildTemplate(defaultsFor("home")));
  const project = { ...store.projects[0], dossier: clean };
  assert.deepEqual(importProject(exportProject(project)).dossier, clean);
  assert.notEqual(await projectRevision(project), await projectRevision(store.projects[0]));
  const saved = serializeProjectStore({ ...store, projects: [project] });
  assert.deepEqual(loadProjectStore(saved, null, project.topology).projects[0].dossier, clean);
});

test("client dossier includes revision and declared metadata in the ZIP and a PDF", async () => {
  const topology = buildTemplate(defaultsFor("home"));
  const project = { id: "client", name: "Test", topology, dossier: {
    client: "Example Company", reference: "REF-12", technician: "Technician", scope: "Office network",
  } };
  const files = unzipSync(await createDeploymentDossier(generateConfigurations(topology), project));
  const details = JSON.parse(strFromU8(files["INFORMATIONS-CLIENT.json"]));
  const manifest = JSON.parse(strFromU8(files["MANIFESTE.json"]));
  assert.equal(details.source, "user-declared-project-metadata");
  assert.deepEqual(details.details, project.dossier);
  assert.equal(details.projectRevision, manifest.projectRevision);
  assert.ok(manifest.files.some((file: { name: string }) => file.name === "INFORMATIONS-CLIENT.json"));
  assert.ok((await PDFDocument.load(files["DOSSIER.pdf"])).getPageCount() >= 1);
});
