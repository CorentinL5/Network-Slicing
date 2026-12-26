import { escapeCsvCell } from "./ipam.ts";
import { qualificationMatrix, interventionEvidenceBlockers, type TestEvidence } from "./qualification.ts";
import { projectRevision } from "./revision.ts";
import type { LabReport } from "./labEvidence.ts";
import type { Project } from "./projects.ts";

/** Export declared coverage and evidence separately. A lab result does not certify hardware. */
export async function qualificationCsv(project: Project, reports: LabReport[], field: Record<string, TestEvidence> = {}) {
  const revision = await projectRevision(project);
  const matrix = qualificationMatrix(project.topology);
  const rows: (string | number)[][] = [["Project revision", "Device", "Model", "Firmware", "Profile status", "Version scope", "Requested capabilities", "Batfish reported parse", "Containerlab reported state", "Technician declaration", "Tested model", "Tested firmware", "Test reference", "Test date", "Positive result", "Negative result", "Recovery result"]];
  for (const entry of matrix) {
    const result = (engine: LabReport["engine"]) => {
      const report = reports.find(item => item.engine === engine && item.revision === revision);
      return report?.checks.find(check => check.deviceId === entry.id)?.code ?? "No matching report";
    };
    const evidence = Object.hasOwn(field, entry.id) ? field[entry.id] : undefined;
    const accepted = evidence?.passed && interventionEvidenceBlockers([entry], { [entry.id]: evidence }).length === 0;
    rows.push([revision, entry.hostname, entry.model, entry.version, entry.status, entry.versionStatus,
      entry.features.map(feature => `${feature.capability}:${feature.mode}`).join(" "), result("batfish"), result("containerlab"),
      accepted ? "Passed (declared)" : evidence?.passed ? "Incomplete or mismatched" : evidence ? "Not passed (declared)" : "No declaration",
      evidence?.model ?? "", evidence?.version ?? "", evidence?.reference ?? "", evidence?.fieldTest?.testedAt ?? "",
      evidence?.fieldTest?.positive ?? "", evidence?.fieldTest?.negative ?? "", evidence?.fieldTest?.recovery ?? ""]);
  }
  return rows.map(row => row.map(escapeCsvCell).join(",")).join("\r\n") + "\r\n";
}
