import type { FlowTest, Topology } from "./projects.ts";
import { simulateFlow, simulateLinkFailure, type FlowProbe, type SimulationResult } from "./simulation.ts";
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
