import type { FlowTest, Topology } from "./projects.ts";
import { simulateFlow, simulateLinkFailure, simulateLinkFailures, type FlowProbe, type SimulationResult } from "./simulation.ts";
import { buildDeploymentDependencies } from "./deploymentDependencies.ts";
import { escapeCsvCell } from "./ipam.ts";

function uniqueEndpoint(topology: Topology, id: string) {
  const node = topology.nodes.find(item => item.id === id);
  if (!node || ["switch", "ap"].includes(node.data.kind)) return false;
  return node.data.ports.filter(port => port.enabled).reduce((count, port) => count + Number(Boolean(port.address || port.dhcp)) + (port.subinterfaces ?? []).filter(sub => sub.enabled && sub.address).length, 0) === 1;
}

export function runFlowTests(topology: Topology) {
  return (topology.flowTests ?? []).map(test => {
    const probe: FlowProbe = test.protocol === "icmp" ? { protocol: "icmp" } : { protocol: test.protocol, sourcePort: test.sourcePort, destinationPort: test.destinationPort };
    let result: SimulationResult;
    try {
      if (!uniqueEndpoint(topology, test.source) || !uniqueEndpoint(topology, test.target)) throw new Error("Choisissez deux équipements avec une seule interface IPv4 active pour cette recette.");
      result = test.failureEdge ? simulateLinkFailure(topology, test.source, test.target, test.failureEdge, probe).after : simulateFlow(topology, test.source, test.target, probe);
    } catch (error) {
      result = { status: "unknown", reachable: false, path: [], message: (error as Error).message };
    }
    return { test, result, outcome: result.status === "unknown" ? "unknown" as const : result.status === test.expected ? "pass" as const : "fail" as const };
  });
}

/** The temporary outage replaces any outage stored on the saved check. */
export function runFailureScenario(topology: Topology, testId: string, edgeIds: string[]) {
  const test = topology.flowTests?.find(item => item.id === testId);
  if (!test) throw new Error("Controle introuvable.");
  if (!uniqueEndpoint(topology, test.source) || !uniqueEndpoint(topology, test.target))
    throw new Error("Choisissez deux equipements avec une seule interface IPv4 active.");
  const probe: FlowProbe = test.protocol === "icmp" ? { protocol: "icmp" } : { protocol: test.protocol, sourcePort: test.sourcePort, destinationPort: test.destinationPort };
  return simulateLinkFailures(topology, test.source, test.target, edgeIds, probe);
}

/** Compare the baseline, each selected link outage, and the combined outage.
 * The saved check's expected result is reported for reference only. An outage
 * may legitimately change that result, so this matrix does not mark it as a pass.
 */
export function failureScenarioMatrix(topology: Topology, testId: string, edgeIds: string[]) {
  const combined = runFailureScenario(topology, testId, edgeIds);
  const test = topology.flowTests!.find(item => item.id === testId)!;
  const rows = [{ scenario: "baseline", failedEdges: [] as string[], result: combined.before }];
  for (const edge of edgeIds) {
    const result = edgeIds.length === 1 ? combined.after : runFailureScenario(topology, testId, [edge]).after;
    rows.push({ scenario: "single", failedEdges: [edge], result });
  }
  if (edgeIds.length > 1) rows.push({ scenario: "combined", failedEdges: [...edgeIds], result: combined.after });
  return { test, rows };
}

export function failureScenarioCsv(topology: Topology, testId: string, edgeIds: string[]) {
  const matrix = failureScenarioMatrix(topology, testId, edgeIds);
  const rows = [["Check", "Scenario", "Failed links", "Saved expectation", "Observed", "Explanation"],
    ...matrix.rows.map(row => [matrix.test.name, row.scenario, row.failedEdges.join(" | "), matrix.test.expected, row.result.status, row.result.message])];
  return rows.map(row => row.map(escapeCsvCell).join(",")).join("\r\n") + "\r\n";
}

/** Use declared service dependency references. A network path never proves that an application responds. */
export function checkServiceDependencies(topology: Topology) {
  const graph = buildDeploymentDependencies(topology);
  const byId = new Map(topology.nodes.map(node => [node.id, node]));
  const services = graph.dependencies.filter(item => /DNS|NTP|RADIUS|SNMP|Syslog|DHCP/i.test(item.reason));
  return services.map(dependency => {
    const consumer = byId.get(dependency.consumer), provider = dependency.provider ? byId.get(dependency.provider) : undefined;
    const port = /DNS/i.test(dependency.reason) ? 53 : /NTP/i.test(dependency.reason) ? 123 : /RADIUS/i.test(dependency.reason) ? 1812 : undefined;
    const declared = provider && (port === 53 ? provider.data.services?.dns : port === 123 ? provider.data.services?.ntp : port === 1812 ? provider.data.services?.radius : false);
    const result = port && declared && uniqueEndpoint(topology, dependency.consumer) && uniqueEndpoint(topology, provider!.id) && !/distribué par DHCP/i.test(dependency.reason)
      ? simulateFlow(topology, consumer!.id, provider!.id, { protocol: "udp", sourcePort: 49152, destinationPort: port })
      : undefined;
    return { dependency, consumer: consumer?.data.hostname ?? dependency.consumer, provider: provider?.data.hostname ?? dependency.target, status: result?.status ?? "unknown", message: result?.message ?? "Vérification du service ou du chemin spécifique requise." };
  });
}

export function flowTestCsv(topology: Topology) {
  const name = (id: string) => topology.nodes.find(node => node.id === id)?.data.hostname ?? id;
  const rows = [["Test", "Source", "Destination", "Protocol", "Destination port", "Failed link", "Expected", "Observed", "Result", "Explanation"],
    ...runFlowTests(topology).map(({ test, result, outcome }) => [test.name, name(test.source), name(test.target), test.protocol, test.protocol === "icmp" ? "" : String(test.destinationPort), test.failureEdge ?? "", test.expected, result.status, outcome, result.message])];
  return rows.map(row => row.map(escapeCsvCell).join(",")).join("\r\n") + "\r\n";
}

export function serviceDependencyCsv(topology: Topology) {
  const rows = [["Consumer", "Provider", "Service", "Logical path", "Explanation"], ...checkServiceDependencies(topology).map(item => [item.consumer, item.provider, item.dependency.reason, item.status, item.message])];
  return rows.map(row => row.map(escapeCsvCell).join(",")).join("\r\n") + "\r\n";
}

export const flowTestBlockers = (topology: Topology) => runFlowTests(topology).filter(item => item.outcome !== "pass").map(item => `${item.test.name} — recette logique ${item.outcome === "fail" ? "en échec" : "indéterminée"}.`);

export function createFlowTest(input: Omit<FlowTest, "id">): FlowTest {
  if (!input.name.trim() || input.name.length > 120 || !input.source || !input.target || input.source === input.target || [input.sourcePort, input.destinationPort].some(port => !Number.isInteger(port) || port < 1 || port > 65535)) throw new Error("Choisissez un nom, deux équipements distincts et des ports valides.");
  return { ...input, name: input.name.trim(), id: crypto.randomUUID() };
}

/** Model simultaneous source PAT for selected TCP/UDP acceptance tests.
 * Each distinct five tuple consumes one port per translator, public address and protocol.
 * The allocation is deterministic and deliberately does not model vendor port reuse.
 */
export function checkConcurrentPat(topology: Topology, selectedIds: string[], first: number, last: number) {
  if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last > 65535 || first > last || selectedIds.length > 100)
    throw new Error("Plage de ports ou nombre de flux invalide.");
  const selected = new Set(selectedIds);
  const failureScenarios = new Set((topology.flowTests ?? []).filter(test => selected.has(test.id)).map(test => test.failureEdge ?? ""));
  if (failureScenarios.size > 1) throw new Error("Choisissez des flux avec le même scénario de panne.");
  const pools = new Map<string, Map<number, string>>();
  const mappings = new Map<string, number>();
  return runFlowTests(topology).filter(({ test }) => selected.has(test.id)).map(({ test, result }) => {
    const base = { id: test.id, name: test.name, translatedPort: undefined as number | undefined, publicAddress: "" };
    if (test.protocol === "icmp") return { ...base, status: "unknown" as const, message: "PAT ICMP hors profil." };
    if (result.status !== "reachable") return { ...base, status: result.status, message: result.message };
    const translations = result.decisions?.filter(decision => decision.method === "SNAT") ?? [];
    if (!translations.length) return { ...base, status: "no-nat" as const, message: "Aucune traduction source sur ce chemin." };
    if (translations.length !== 1 || topology.nodes.filter(node => node.data.hostname === translations[0].device).length !== 1)
      return { ...base, status: "unknown" as const, message: "Traducteur ambigu ou traductions multiples." };
    const translation = translations[0];
    const poolKey = JSON.stringify([translation.device, translation.nextHop, test.protocol]);
    const tuple = JSON.stringify([test.source, test.sourcePort, test.target, test.destinationPort, test.protocol]);
    const mappingKey = JSON.stringify([poolKey, tuple]);
    const pool = pools.get(poolKey) ?? new Map<number, string>();
    pools.set(poolKey, pool);
    let port = mappings.get(mappingKey);
    if (port === undefined) {
      if (test.sourcePort >= first && test.sourcePort <= last && !pool.has(test.sourcePort)) port = test.sourcePort;
      else for (let candidate = first; candidate <= last; candidate++) {
        if (!pool.has(candidate)) { port = candidate; break; }
      }
      if (port === undefined) return { ...base, publicAddress: translation.nextHop, status: "exhausted" as const, message: "Plage PAT épuisée dans ce modèle." };
      pool.set(port, tuple);
      mappings.set(mappingKey, port);
    }
    return { ...base, publicAddress: translation.nextHop, translatedPort: port, status: "allocated" as const, message: "Port attribué dans le modèle logique." };
  });
}
