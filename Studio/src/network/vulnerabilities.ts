import type { Device } from "./model.ts";
import type { Topology } from "./projects.ts";
import { escapeCsvCell } from "./ipam.ts";

export interface CpeProduct {
  name: string;
  title: string;
}
export interface CveFinding {
  id: string;
  description: string;
  score: number | null;
  severity: string;
  exploited: boolean;
  due: string | null;
  published: string;
  modified: string;
  references: string[];
}
export interface CvePage {
  findings: CveFinding[];
  total: number;
  nextIndex: number | null;
  checkedAt: string;
}
export function cveCoverageCsv(topology: Topology, results: Record<string, CvePage>) {
  const rows = [["Device", "Model", "Version", "CPE", "Coverage", "Checked at", "NVD total", "Loaded", "Known exploited in loaded results", "Critical in loaded results"], ...topology.nodes.map(({ data }) => {
    const cpe = data.cpe ?? "";
    const page = Object.hasOwn(results, cpe) ? results[cpe] : undefined;
    const state = !exactCpe(cpe) ? "CPE missing" : !page ? "Not checked" : page.nextIndex !== null || page.findings.length < page.total ? "Partial results" : "Complete NVD response";
    return [data.hostname, data.model ?? data.vendor, data.firmware ?? "", cpe, state, page?.checkedAt ?? "", page?.total ?? "", page?.findings.length ?? "", page?.findings.filter(item => item.exploited).length ?? "", page?.findings.filter(item => item.score !== null && item.score >= 9).length ?? ""];
  })];
  return rows.map(row => row.map(escapeCsvCell).join(",")).join("\r\n") + "\r\n";
}
const nvd = "https://services.nvd.nist.gov/rest/json/";
const family: Record<string, string> = {
  cisco: "Cisco IOS XE",
  fortinet: "Fortinet FortiOS",
  unifi: "Ubiquiti UniFi Network",
  omada: "TP-Link Omada",
  alcatel: "Alcatel-Lucent OmniSwitch",
  mikrotik: "MikroTik RouterOS",
  aruba: "Aruba AOS-CX",
  juniper: "Juniper Junos",
  windows: "Microsoft Windows Server",
  linux: "Linux",
};
export function productSearchTerm(device: Device) {
  return `${device.services?.os === "windows2022" ? "Microsoft Windows Server 2022" : device.services?.os === "windows2025" ? "Microsoft Windows Server 2025" : (family[device.vendor] ?? device.model ?? device.vendor)} ${device.firmware ?? ""}`.trim();
}
export function exactCpe(name: string): boolean {
  const fields = name.split(":");
  return (
    fields.length === 13 &&
    fields[0] === "cpe" &&
    fields[1] === "2.3" &&
    ["a", "o", "h"].includes(fields[2]) &&
    fields
      .slice(3, 6)
      .every(
        (value) =>
          value !== "" &&
          value !== "*" &&
          value !== "-" &&
          !/[\s]/.test(value) &&
          [...value].every((character) => character.charCodeAt(0) > 31),
      )
  );
}
function object(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}
function safeUrl(value: string) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}
export function parseProducts(payload: unknown): CpeProduct[] {
  return array(object(payload).products).flatMap((entry) => {
    const cpe = object(object(entry).cpe),
      name = text(cpe.cpeName);
    if (cpe.deprecated || !exactCpe(name)) return [];
    const titles = array(cpe.titles).map(object),
      title = text(titles.find((t) => t.lang === "en")?.title) || name;
    return [{ name, title }];
  });
}
export function parseCvePage(
  payload: unknown,
  checkedAt = new Date().toISOString(),
): CvePage {
  const response = object(payload);
  const raw = array(response.vulnerabilities);
  const findings = raw.flatMap((item) => {
    const cve = object(object(item).cve),
      id = text(cve.id);
    if (!/^CVE-\d{4}-\d{4,}$/.test(id)) return [];
    const metrics = object(cve.metrics);
    const versions = [
      "cvssMetricV40",
      "cvssMetricV31",
      "cvssMetricV30",
      "cvssMetricV2",
    ];
    let score: number | null = null,
      severity = "Non évalué";
    for (const version of versions) {
      const items = array(metrics[version]).map(object);
      const metric = items.find((m) => m.type === "Primary") ?? items[0];
      if (metric) {
        const data = object(metric.cvssData);
        if (
          typeof data.baseScore === "number" &&
          data.baseScore >= 0 &&
          data.baseScore <= 10
        ) {
          score = data.baseScore;
          severity =
            text(data.baseSeverity) ||
            text(metric.baseSeverity) ||
            "Non évalué";
          break;
        }
      }
    }
    const descriptions = array(cve.descriptions).map(object),
      description =
        text(descriptions.find((d) => d.lang === "fr")?.value) ||
        text(descriptions.find((d) => d.lang === "en")?.value) ||
        "Description indisponible.";
    return [
      {
        id,
        description,
        score,
        severity,
        exploited: !!text(cve.cisaExploitAdd),
        due: text(cve.cisaActionDue) || null,
        published: text(cve.published),
        modified: text(cve.lastModified),
        references: array(cve.references)
          .map(object)
          .map((r) => safeUrl(text(r.url)))
          .filter((url): url is string => !!url),
      },
    ];
  });
  const total =
      typeof response.totalResults === "number" && response.totalResults >= 0
        ? response.totalResults
        : findings.length,
    start = typeof response.startIndex === "number" ? response.startIndex : 0;
  return {
    findings,
    total,
    nextIndex:
      raw.length && start + raw.length < total ? start + raw.length : null,
    checkedAt,
  };
}
let lastRequest = 0;
async function request(
  path: string,
  params: Record<string, string>,
  signal?: AbortSignal,
): Promise<unknown> {
  const wait = Math.max(0, 6000 - (Date.now() - lastRequest));
  if (wait)
    await new Promise<void>((resolve, reject) => {
      const done = () => {
        signal?.removeEventListener("abort", cancel);
        resolve();
      };
      const cancel = () => {
        clearTimeout(timer);
        reject(new DOMException("Annulé", "AbortError"));
      };
      const timer = setTimeout(done, wait);
      signal?.addEventListener("abort", cancel, { once: true });
      if (signal?.aborted) cancel();
    });
  if (signal?.aborted) throw new DOMException("Annulé", "AbortError");
  lastRequest = Date.now();
  const url = new URL(path, nvd);
  for (const [key, value] of Object.entries(params))
    if (key !== "isVulnerable") url.searchParams.set(key, value);
  if ("isVulnerable" in params) url.search += "&isVulnerable";
  const response = await fetch(url, {
    signal,
    headers: { Accept: "application/json" },
  });
  if (!response.ok)
    throw new Error(
      response.status === 403 || response.status === 429
        ? "Limite de requêtes NVD. Réessayez dans quelques instants."
        : `NVD indisponible (HTTP ${response.status}).`,
    );
  return response.json();
}
export async function searchCpe(
  term: string,
  signal?: AbortSignal,
): Promise<CpeProduct[]> {
  if (term.trim().length < 3)
    throw new Error("Indiquez le produit et sa version.");
  return parseProducts(
    await request(
      "cpes/2.0",
      { keywordSearch: term.trim(), resultsPerPage: "100" },
      signal,
    ),
  );
}
export async function checkCpe(
  name: string,
  startIndex = 0,
  signal?: AbortSignal,
): Promise<CvePage> {
  if (!exactCpe(name))
    throw new Error("Sélectionnez un CPE précis avec une version.");
  // isVulnerable selects applicability records marked vulnerable by NVD.
  return parseCvePage(
    await request(
      "cves/2.0",
      {
        cpeName: name,
        isVulnerable: "",
        resultsPerPage: "100",
        startIndex: String(startIndex),
      },
      signal,
    ),
  );
}
