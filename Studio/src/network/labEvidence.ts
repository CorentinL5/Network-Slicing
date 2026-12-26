import { sha256 } from "./revision.ts";
import type { Project } from "./projects.ts";

export type LabEngine = "batfish" | "containerlab";
export interface LabPlanDevice { id: string; hostname: string; input?: string; containerName?: string }
export interface LabPlan { version: 1; engine: LabEngine; revision: string; devices: LabPlanDevice[]; files: { name: string; sha256: string }[] }
export interface LabCheck { deviceId: string; status: "pass" | "fail" | "unknown" | "omitted"; code: "parsed" | "parse-incomplete" | "identity-mismatch" | "container-running" | "container-not-ready" | "missing-result" | "engine-unavailable" | "not-exported" }
export interface LabReport { version: 1; engine: LabEngine; revision: string; manifestDigest: string; collectedAt: string; engineVersion: string; issues: number | null; checks: LabCheck[] }
export interface LabEvidence { manifest: string; report: LabReport }
const hex = /^[a-f0-9]{64}$/;
const max = 1_000_000;
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const exact = (value: Record<string, unknown>, keys: string[]) => Object.keys(value).every(key => keys.includes(key));
const text = (value: unknown, length = 120): value is string => typeof value === "string" && value.length > 0 && value.length <= length && [...value].every(character => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127);
const fail = (): never => { throw new Error("Rapport ou manifeste de laboratoire invalide."); };

export async function makeLabPlan(engine: LabEngine, revision: string, devices: LabPlanDevice[], files: Record<string, Uint8Array>): Promise<string> {
  const entries = await Promise.all(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)).map(async ([name, bytes]) => ({ name, sha256: await sha256(bytes) })));
  return JSON.stringify({ version: 1, engine, revision, devices, files: entries } satisfies LabPlan, null, 2);
}
export function readLabPlan(raw: string, project: Project, revision: string): LabPlan {
  if (raw.length > max) fail();
  const value: unknown = JSON.parse(raw);
  if (!object(value) || !exact(value, ["version", "engine", "revision", "devices", "files"]) || value.version !== 1 || (value.engine !== "batfish" && value.engine !== "containerlab") || value.revision !== revision || !Array.isArray(value.devices) || value.devices.length !== project.topology.nodes.length || !Array.isArray(value.files) || value.files.length > 4000) return fail();
  const devices = value.devices.map(item => {
    if (!object(item) || !exact(item, ["id", "hostname", "input", "containerName"]) || !text(item.id, 4096) || !text(item.hostname, 4096) || !project.topology.nodes.some(node => node.id === item.id && node.data.hostname === item.hostname) || (item.input !== undefined && (!text(item.input, 256) || !/^snapshot\/configs\/[A-Za-z0-9_-]+\.cfg$/.test(item.input))) || (item.containerName !== undefined && (!text(item.containerName, 256) || !/^clab-network-studio-lab-[a-z0-9-]+$/.test(item.containerName)))) return fail();
    return { id: item.id, hostname: item.hostname, ...(item.input ? { input: item.input as string } : {}), ...(item.containerName ? { containerName: item.containerName as string } : {}) };
  });
  if (new Set(devices.map(item => item.id)).size !== devices.length) fail();
  const files = value.files.map(item => {
    if (!object(item) || !exact(item, ["name", "sha256"]) || !text(item.name, 256) || !/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\.[A-Za-z0-9.]+$/.test(item.name) || typeof item.sha256 !== "string" || !hex.test(item.sha256)) return fail();
    return { name: item.name, sha256: item.sha256 };
  });
  if (new Set(files.map(item => item.name)).size !== files.length || devices.some(item => item.input && !files.some(file => file.name === item.input)) || !files.some(file => file.name === "lab-runner.py") || devices.some(item => value.engine === "containerlab" ? !item.containerName || item.input : Boolean(item.containerName))) fail();
  return { version: 1, engine: value.engine, revision, devices, files };
}
const codeStatus: Record<LabCheck["code"], LabCheck["status"]> = { parsed: "pass", "parse-incomplete": "fail", "identity-mismatch": "unknown", "container-running": "pass", "container-not-ready": "fail", "missing-result": "unknown", "engine-unavailable": "unknown", "not-exported": "omitted" };
export function readLabReport(raw: string, plan: LabPlan, manifestDigest: string): LabReport {
  if (raw.length > max) fail();
  const value: unknown = JSON.parse(raw);
  if (!object(value) || value.version !== 1 || value.engine !== plan.engine || value.revision !== plan.revision || value.manifestDigest !== manifestDigest || !text(value.collectedAt) || !Number.isFinite(Date.parse(value.collectedAt)) || !text(value.engineVersion) || (value.issues !== null && (!Number.isSafeInteger(value.issues) || Number(value.issues) < 0)) || !Array.isArray(value.checks) || value.checks.length !== plan.devices.length) return fail();
  const checks = value.checks.map(item => {
    if (!object(item) || !text(item.deviceId, 4096) || !text(item.code) || !Object.hasOwn(codeStatus, item.code) || codeStatus[item.code as LabCheck["code"]] !== item.status) return fail();
    const device = plan.devices.find(device => device.id === item.deviceId);
    if (!device || (plan.engine === "batfish" && (!device.input !== (item.status === "omitted"))) || (plan.engine === "batfish" && String(item.code).startsWith("container-")) || (plan.engine === "containerlab" && ["parsed", "parse-incomplete", "identity-mismatch", "not-exported"].includes(String(item.code)))) return fail();
    return { deviceId: item.deviceId, status: item.status as LabCheck["status"], code: item.code as LabCheck["code"] };
  });
  if (new Set(checks.map(item => item.deviceId)).size !== checks.length) fail();
  return { version: 1, engine: plan.engine, revision: plan.revision, manifestDigest, collectedAt: value.collectedAt, engineVersion: value.engineVersion, issues: value.issues as number | null, checks };
}

const storageKey = (revision: string, engine: LabEngine) => `network-studio-lab:${revision}:${engine}`;
export async function rememberLabPlan(raw: string, project: Project, revision: string) {
  const plan = readLabPlan(raw, project, revision);
  const digest = await sha256(new TextEncoder().encode(raw));
  const key = storageKey(revision, plan.engine);
  const previous = JSON.parse(localStorage.getItem(key) ?? "null");
  if (previous?.digest !== digest) localStorage.setItem(key, JSON.stringify({ raw, digest }));
  return plan;
}
export function forgetLabEvidence(revision: string, engine: LabEngine) { localStorage.removeItem(storageKey(revision, engine)); }
export async function importLabReport(raw: string, project: Project, revision: string, engine: LabEngine) {
  const saved = JSON.parse(localStorage.getItem(storageKey(revision, engine)) ?? "null");
  if (!saved || typeof saved.raw !== "string") throw new Error("Importez d’abord le manifeste correspondant à cette révision.");
  const plan = readLabPlan(saved.raw, project, revision);
  const digest = await sha256(new TextEncoder().encode(saved.raw));
  const report = readLabReport(raw, plan, digest);
  localStorage.setItem(storageKey(revision, engine), JSON.stringify({ raw: saved.raw, digest, report }));
  return report;
}
export async function validateLabEvidence(evidence: LabEvidence, project: Project, revision: string): Promise<LabEvidence> {
  const plan = readLabPlan(evidence.manifest, project, revision);
  const report = readLabReport(JSON.stringify(evidence.report), plan, await sha256(new TextEncoder().encode(evidence.manifest)));
  return { manifest: evidence.manifest, report };
}
export async function loadLabEvidence(project: Project, revision: string): Promise<LabEvidence[]> {
  const reports: LabEvidence[] = [];
  for (const engine of ["batfish", "containerlab"] as const) try {
    const saved = JSON.parse(localStorage.getItem(storageKey(revision, engine)) ?? "null");
    if (!saved?.report) continue;
    reports.push(await validateLabEvidence({ manifest: saved.raw, report: saved.report }, project, revision));
  } catch { /* Missing or stale evidence is not qualification. */ }
  return reports;
}
export async function loadLabReports(project: Project, revision: string): Promise<LabReport[]> { return (await loadLabEvidence(project, revision)).map(item => item.report); }
