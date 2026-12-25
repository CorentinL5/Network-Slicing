import type { Edge } from "@xyflow/react";
import type { AgentReport } from "./agentReport.ts";
import type { Topology } from "./projects.ts";

export interface NeighborObservation {
  localDevice: string;
  localPort: string;
  remoteDevice: string;
  remotePort: string;
  protocol: "LLDP" | "CDP";
}
export interface LinkProposal {
  observation: NeighborObservation;
  status: "proposed" | "existing" | "conflict" | "unmapped";
  edge?: Edge;
  evidence: number;
  reason: string;
}

const portPrefixes: [RegExp, string][] = [
  [/^(?:gi|gigabitethernet)(?=\d)/i, "GigabitEthernet"],
  [/^(?:te|tengigabitethernet)(?=\d)/i, "TenGigabitEthernet"],
  [/^(?:fa|fastethernet)(?=\d)/i, "FastEthernet"],
  [/^(?:eth|ethernet)(?=\d)/i, "Ethernet"],
];
function normalizedPort(value: string) {
  const compact = value.trim().replace(/\s+/g, "");
  for (const [pattern, prefix] of portPrefixes)
    if (pattern.test(compact))
      return compact.replace(pattern, prefix).toLowerCase();
  return compact.toLowerCase();
}
function validPort(value: string) {
  return /^[A-Za-z][A-Za-z0-9/.-]{0,63}$/.test(value);
}
function validName(value: string) {
  return /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(value);
}

/** Parse only explicit Cisco detail fields. A truncated/failed command is never evidence. */
export function discoverNeighbors(report: AgentReport): NeighborObservation[] {
  const result: NeighborObservation[] = [];
  for (const target of report.targets) {
    if (target.vendor !== "cisco-ios") continue;
    for (const command of target.commands) {
      if (command.status !== "ok" || command.truncated) continue;
      const protocol =
        command.command === "show lldp neighbors detail"
          ? "LLDP"
          : command.command === "show cdp neighbors detail"
            ? "CDP"
            : null;
      if (!protocol) continue;
      const blocks = command.stdout.split(
        /^\s*-{5,}\s*$|(?=^Device ID:)|(?=^Local Intf:)/m,
      );
      for (const block of blocks) {
        const remote = (
          protocol === "LLDP"
            ? /^\s*System Name:\s*(\S+)\s*$/im
            : /^\s*Device ID:\s*(\S+)\s*$/im
        ).exec(block)?.[1];
        const local = (
          protocol === "LLDP"
            ? /^\s*Local Intf:\s*(\S+)\s*$/im
            : /^\s*Interface:\s*([^,\s]+),/im
        ).exec(block)?.[1];
        const remotePort = (
          protocol === "LLDP"
            ? /^\s*Port id:\s*(\S+)\s*$/im
            : /Port ID \(outgoing port\):\s*(\S+)\s*$/im
        ).exec(block)?.[1];
        if (
          remote &&
          local &&
          remotePort &&
          validName(remote) &&
          validPort(local) &&
          validPort(remotePort)
        )
          result.push({
            localDevice: target.name,
            localPort: local,
            remoteDevice: remote,
            remotePort,
            protocol,
          });
      }
    }
  }
  return result;
}

const endpointKey = (node: string, port: string) =>
  JSON.stringify([node, port]);
const pairKey = (a: string, b: string) => JSON.stringify([a, b].sort());

export function proposeLinks(
  topology: Topology,
  observations: NeighborObservation[],
): LinkProposal[] {
  const resolve = (name: string, port: string) => {
    const nodes = topology.nodes.filter(
      (node) => node.data.hostname.toLowerCase() === name.toLowerCase(),
    );
    if (nodes.length !== 1) return null;
    const ports = nodes[0].data.ports.filter(
      (item) => normalizedPort(item.name) === normalizedPort(port),
    );
    return ports.length === 1
      ? { node: nodes[0].id, port: ports[0].name }
      : null;
  };
  const occupied = new Map<string, string>();
  const existing = new Set<string>();
  for (const edge of topology.edges) {
    if (!edge.sourceHandle || !edge.targetHandle) continue;
    const a = endpointKey(edge.source, edge.sourceHandle),
      b = endpointKey(edge.target, edge.targetHandle);
    occupied.set(a, b);
    occupied.set(b, a);
    existing.add(pairKey(a, b));
  }
  const proposals = new Map<string, LinkProposal>();
  const unresolved: LinkProposal[] = [];
  const observedPeers = new Map<string, Set<string>>();
  function peer(a: string, b: string) {
    const group = observedPeers.get(a) ?? new Set<string>();
    group.add(b);
    observedPeers.set(a, group);
  }
  for (const observation of observations) {
    const from = resolve(observation.localDevice, observation.localPort),
      to = resolve(observation.remoteDevice, observation.remotePort);
    if (!from || !to || from.node === to.node) {
      unresolved.push({
        observation,
        status: "unmapped",
        evidence: 1,
        reason:
          "Identifiez les deux équipements et leurs ports dans le projet.",
      });
      continue;
    }
    const a = endpointKey(from.node, from.port),
      b = endpointKey(to.node, to.port),
      key = pairKey(a, b);
    peer(a, b);
    peer(b, a);
    const saved = proposals.get(key);
    if (saved) {
      saved.evidence++;
      continue;
    }
    const status = existing.has(key)
      ? "existing"
      : occupied.has(a) || occupied.has(b)
        ? "conflict"
        : "proposed";
    proposals.set(key, {
      observation,
      status,
      evidence: 1,
      reason:
        status === "existing"
          ? "Liaison déjà présente."
          : status === "conflict"
            ? "Un port est déjà raccordé."
            : "Vérifiez cette observation avant de créer la liaison.",
      edge: {
        id: `discovery-${key}`,
        source: from.node,
        sourceHandle: from.port,
        target: to.node,
        targetHandle: to.port,
      },
    });
  }
  for (const proposal of proposals.values()) {
    const edge = proposal.edge!;
    if (
      proposal.status === "proposed" &&
      [
        endpointKey(edge.source, edge.sourceHandle!),
        endpointKey(edge.target, edge.targetHandle!),
      ].some((key) => (observedPeers.get(key)?.size ?? 0) > 1)
    ) {
      proposal.status = "conflict";
      proposal.reason = "Observations contradictoires pour un port.";
    }
  }
  return [...proposals.values(), ...unresolved];
}
