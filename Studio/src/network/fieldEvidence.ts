import type { TestEvidence } from "./qualification.ts";
import type { Project } from "./projects.ts";
import { projectRevision, sha256 } from "./revision.ts";
import { prepareDeployment } from "./configurations.ts";

const MAX_BYTES = 500_000;
const text = (value: unknown, max = 120): value is string => typeof value === "string" && value.length <= max && [...value].every(character => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127);
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

export function readFieldEvidence(value: unknown): TestEvidence {
  if (!record(value) || !text(value.model) || !text(value.version) || !text(value.reference) || typeof value.passed !== "boolean") throw new Error("Invalid field test evidence");
  const result: TestEvidence = { model: value.model, version: value.version, reference: value.reference, passed: value.passed };
  if (value.fieldTest !== undefined) {
    const test = value.fieldTest;
    if (!record(test) || !text(test.testedAt, 30) || !Number.isFinite(Date.parse(test.testedAt)) || !text(test.positive, 500) || !text(test.negative, 500) || !text(test.recovery, 500)) throw new Error("Invalid field test detail");
    result.fieldTest = { testedAt: test.testedAt, positive: test.positive, negative: test.negative, recovery: test.recovery };
  }
  return result;
}

/** Bind declarations to the actual generated output, including separate candidates. */
export function configurationEvidenceDigest(project: Project) {
  const preparation = prepareDeployment(project.topology);
  return sha256(new TextEncoder().encode(JSON.stringify(preparation.devices.map(entry => ({ id: entry.id, configuration: entry.configuration ?? null })))));
}

export async function exportFieldEvidence(project: Project, evidence: Record<string, TestEvidence>) {
  const entries = project.topology.nodes.flatMap(node => Object.hasOwn(evidence, node.id) ? [{ id: node.id, evidence: readFieldEvidence(evidence[node.id]) }] : []);
  const raw = JSON.stringify({ version: 2, revision: await projectRevision(project), configurationDigest: await configurationEvidenceDigest(project), source: "technician-declared", entries }, null, 2);
  if (new TextEncoder().encode(raw).length > MAX_BYTES) throw new Error("Field report too large");
  return raw;
}

export async function importFieldEvidence(raw: string, project: Project): Promise<Record<string, TestEvidence>> {
  if (raw.length > MAX_BYTES) throw new Error("Field report too large");
  const value: unknown = JSON.parse(raw);
  if (!record(value) || (value.version !== 1 && value.version !== 2) || value.source !== "technician-declared" || value.revision !== await projectRevision(project) || !Array.isArray(value.entries) || value.entries.length > project.topology.nodes.length) throw new Error("Field report does not match the project revision");
  if (value.version === 2 && value.configurationDigest !== await configurationEvidenceDigest(project)) throw new Error("Field report does not match the generated configurations");
  const result: Record<string, TestEvidence> = Object.create(null);
  const ids = new Set(project.topology.nodes.map(node => node.id));
  for (const entry of value.entries) {
    if (!record(entry) || typeof entry.id !== "string" || !ids.has(entry.id) || Object.hasOwn(result, entry.id)) throw new Error("Invalid field report device");
    const evidence = readFieldEvidence(entry.evidence);
    if (evidence.passed && (!evidence.fieldTest || value.version === 1)) evidence.passed = false;
    result[entry.id] = evidence;
  }
  return result;
}
