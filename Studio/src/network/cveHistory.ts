import { exactCpe, type CvePage } from "./vulnerabilities.ts";
import { escapeCsvCell } from "./ipam.ts";

export interface CveObservation { cpe: string; checkedAt: string; total: number; complete: boolean; ids: string[]; exploited: string[]; critical: string[] }
const storage = "network-studio-cve-history-v1";
const cve = /^CVE-\d{4}-\d{4,}$/;
const max = 3_000_000;
const validIds = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 2000 && value.every(id => typeof id === "string" && id.length <= 32 && cve.test(id)) && new Set(value).size === value.length;
export function readCveHistory(raw: string | null): CveObservation[] {
  if (!raw) return [];
  if (raw.length > max) throw new Error("Historique CVE trop volumineux.");
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.length > 200) throw new Error("Historique CVE invalide.");
  return parsed.map(item => {
    if (!item || typeof item.cpe !== "string" || item.cpe.length > 512 || !exactCpe(item.cpe) || typeof item.checkedAt !== "string" || !Number.isFinite(Date.parse(item.checkedAt)) || !Number.isSafeInteger(item.total) || item.total < 0 || typeof item.complete !== "boolean" || !validIds(item.ids) || !validIds(item.exploited) || !validIds(item.critical) || item.ids.length > item.total || (item.complete && item.ids.length !== item.total) || [...item.exploited, ...item.critical].some(id => !item.ids.includes(id))) throw new Error("Observation CVE invalide.");
    return { cpe: item.cpe, checkedAt: item.checkedAt, total: item.total, complete: item.complete, ids: item.ids, exploited: item.exploited, critical: item.critical };
  });
}
export function observeCve(cpeName: string, page: CvePage): CveObservation {
  if (!exactCpe(cpeName)) throw new Error("CPE exact requis.");
  const findings = [...new Map(page.findings.filter(item => cve.test(item.id) && item.id.length <= 32).map(item => [item.id, item])).values()].slice(0, Math.min(2000, page.total));
  return { cpe: cpeName, checkedAt: page.checkedAt, total: page.total, complete: page.nextIndex === null && findings.length === page.total,
    ids: findings.map(item => item.id).sort(), exploited: findings.filter(item => item.exploited).map(item => item.id).sort(), critical: findings.filter(item => item.score !== null && item.score >= 9).map(item => item.id).sort() };
}
export function appendCveObservation(history: CveObservation[], observation: CveObservation) {
  const same = history.filter(item => item.cpe === observation.cpe && item.checkedAt !== observation.checkedAt).sort((a, b) => Date.parse(b.checkedAt) - Date.parse(a.checkedAt)).slice(0, 9);
  const next = [...history.filter(item => item.cpe !== observation.cpe), ...same, observation].sort((a, b) => Date.parse(b.checkedAt) - Date.parse(a.checkedAt)).slice(0, 200);
  while (JSON.stringify(next).length > max && next.length > 1) next.pop();
  return readCveHistory(JSON.stringify(next));
}
export function compareCveObservations(before: CveObservation, after: CveObservation) {
  if (before.cpe !== after.cpe || !before.complete || !after.complete || Date.parse(before.checkedAt) >= Date.parse(after.checkedAt)) return undefined;
  const previous = new Set(before.ids), current = new Set(after.ids);
  return { added: after.ids.filter(id => !previous.has(id)), absent: before.ids.filter(id => !current.has(id)), newlyExploited: after.exploited.filter(id => !before.exploited.includes(id)) };
}
export function loadCveHistory() { try { return readCveHistory(localStorage.getItem(storage)); } catch { return []; } }
export function saveCveHistory(history: CveObservation[]) { localStorage.setItem(storage, JSON.stringify(readCveHistory(JSON.stringify(history)))); }
export function cveHistoryCsv(history: CveObservation[]) {
  const rows = [["CPE", "Checked at", "Coverage", "NVD total", "Loaded IDs", "Known exploited IDs", "Critical IDs"], ...history.map(item => [item.cpe, item.checkedAt, item.complete ? "Complete" : "Partial", item.total, item.ids.join(" "), item.exploited.join(" "), item.critical.join(" ")])];
  return rows.map(row => row.map(escapeCsvCell).join(",")).join("\r\n") + "\r\n";
}
