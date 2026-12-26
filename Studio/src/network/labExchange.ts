import { strToU8, zipSync } from "fflate";
import { generateConfigurations, prepareDeployment } from "./configurations.ts";
import { exportProject, type Project } from "./projects.ts";
import { projectRevision } from "./revision.ts";
import { makeLabPlan, type LabPlanDevice } from "./labEvidence.ts";
import { labRunner } from "./labRunner.ts";

export const labKinds = ["linux", "cisco_iol", "cisco_csr1000v", "arista_ceos", "juniper_crpd", "nokia_srlinux"] as const;
export type LabKind = typeof labKinds[number];
export interface LabMapping {
  kind: LabKind;
  image: string;
  ports: Record<string, string>;
}

function safeHostname(hostname: string) {
  if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,62}$/.test(hostname))
    throw new Error("Invalid device hostname.");
  return hostname.toLowerCase();
}

/** Build only an isolated lab topology. Physical scripts are included as reference files. */
export async function exportContainerlab(project: Project, mappings: Record<string, LabMapping>): Promise<Uint8Array> {
  const { topology } = project;
  const configs = generateConfigurations(topology);
  const names = new Map(topology.nodes.map((node) => [node.id, safeHostname(node.data.hostname).replaceAll("_", "-")]));
  if (new Set(names.values()).size !== names.size) throw new Error("Lab node names collide after normalization.");
  const portNames = new Map<string, Set<string>>();
  const files: Record<string, Uint8Array> = Object.create(null);
  const yaml = ["name: network-studio-lab", "topology:", "  nodes:"];
  for (const node of topology.nodes) {
    const mapping = Object.hasOwn(mappings, node.id) ? mappings[node.id] : undefined;
    if (!mapping || !labKinds.includes(mapping.kind) ||
        !/^[a-zA-Z0-9][a-zA-Z0-9./_:@-]{0,199}$/.test(mapping.image) ||
        mapping.image.includes("..") || mapping.image.includes("://"))
      throw new Error(`${node.data.hostname}: choose a lab kind and an authorized image reference.`);
    const used = new Set<string>();
    for (const edge of topology.edges.filter((edge) => edge.source === node.id || edge.target === node.id)) {
      const port = edge.source === node.id ? edge.sourceHandle : edge.targetHandle;
      const virtual = port && Object.hasOwn(mapping.ports, port) ? mapping.ports[port] : "";
      if (!virtual || !/^[A-Za-z0-9][A-Za-z0-9/_.-]{0,62}$/.test(virtual) || virtual === "eth0" || used.has(virtual))
        throw new Error(`${node.data.hostname}: specify a unique virtual data interface for ${port ?? "?"}.`);
      used.add(virtual);
    }
    portNames.set(node.id, used);
    yaml.push(`    ${names.get(node.id)}:`, `      kind: ${mapping.kind}`, `      image: ${JSON.stringify(mapping.image)}`);
  }
  yaml.push(topology.edges.length ? "  links:" : "  links: []");
  for (const edge of topology.edges) {
    const a = mappings[edge.source].ports[edge.sourceHandle!];
    const b = mappings[edge.target].ports[edge.targetHandle!];
    if (!portNames.get(edge.source)?.has(a) || !portNames.get(edge.target)?.has(b))
      throw new Error("Unknown lab link endpoint.");
    yaml.push(`    - endpoints: [${JSON.stringify(names.get(edge.source) + ":" + a)}, ${JSON.stringify(names.get(edge.target) + ":" + b)}]`);
  }
  files["network-studio.clab.yml"] = strToU8(yaml.join("\n") + "\n");
  for (const config of configs) files["reference-configs/" + config.filename] = strToU8(config.text);
  const revision = await projectRevision(project);
  files["README.md"] = strToU8([
    "# Containerlab topology export",
    `Design revision: ${revision}`,
    "The topology contains virtual node and link definitions. Verify every kind, image and virtual interface on your isolated lab host.",
    "Use only images you are authorized to run. No image, credentials or management connection is bundled.",
    "Physical device scripts are reference files. Adapt interface names and platform-specific commands before using any configuration in the virtual lab. They are intentionally not loaded as startup configurations.",
    "Logical intersite links must be modeled separately where required.",
    "After preparing and deploying the authorized lab yourself, run python3 lab-runner.py locally. It inspects container state only. Import LAB-REPORT.json and LAB-MANIFEST.json into Studio.",
    "Documentation: https://containerlab.dev/manual/topo-def-file/",
  ].join("\n"));
  files["topologie.json"] = strToU8(exportProject(project));
  const devices = topology.nodes.map(node => ({ id: node.id, hostname: node.data.hostname, containerName: `clab-network-studio-lab-${names.get(node.id)}` }));
  files["lab-runner.py"] = strToU8(labRunner);
  files["LAB-MANIFEST.json"] = strToU8(await makeLabPlan("containerlab", revision, devices, files));
  return zipSync(files);
}

function snapshotConfig(vendor: string, text: string) {
  const lines = text.split(/\r?\n/);
  if (vendor === "cisco") {
    return lines.filter((line) => !["enable", "configure terminal", "end"].includes(line.trim()))
      .map((line) => line.trim() === "exit" ? (line.startsWith("  ") ? " !" : "!") : line).join("\n");
  }
  if (vendor === "juniper")
    return lines.filter((line) => line.startsWith("set ")).join("\n") + "\n";
  return lines.filter((line) => !line.trim().startsWith("#")).join("\n");
}

/** Package a partial analysis snapshot for a separately installed Batfish instance. */
export async function exportBatfish(project: Project): Promise<Uint8Array> {
  const preparation = prepareDeployment(project.topology);
  const errors = preparation.findings.filter(item => item.severity === "error");
  if (errors.length) throw new Error(errors.map(item => item.message).join("\n"));
  const supported = new Set(["cisco", "juniper", "fortinet"]);
  const nodes = new Map(preparation.devices.map(entry => [entry.id, { data: entry.device, config: entry.configuration }]));
  const included = new Set<string>();
  const omitted: string[] = [];
  const files: Record<string, Uint8Array> = Object.create(null);
  const devices: LabPlanDevice[] = [];
  for (const [id, { data, config }] of nodes) {
    if (!supported.has(data.vendor) || data.kind === "pc" || !config) {
      omitted.push(`${data.hostname} (${data.vendor})`);
      devices.push({ id, hostname: data.hostname });
      continue;
    }
    included.add(id);
    const input = "snapshot/configs/" + safeHostname(data.hostname) + ".cfg";
    files[input] = strToU8(snapshotConfig(data.vendor, config.text));
    devices.push({ id, hostname: data.hostname, input });
  }
  if (!included.size) throw new Error("No supported generated router, switch or firewall configuration for this snapshot.");
  const edges = project.topology.edges.flatMap((edge) => {
    if (!included.has(edge.source) || !included.has(edge.target) || !edge.sourceHandle || !edge.targetHandle) return [];
    const a = { hostname: safeHostname(nodes.get(edge.source)!.data.hostname), interfaceName: edge.sourceHandle };
    const b = { hostname: safeHostname(nodes.get(edge.target)!.data.hostname), interfaceName: edge.targetHandle };
    return [{ node1: a, node2: b }, { node1: b, node2: a }];
  });
  files["snapshot/batfish/layer1_topology.json"] = strToU8(JSON.stringify({ edges }, null, 2));
  const revision = await projectRevision(project);
  files["README.md"] = strToU8([
    "# Batfish analysis input — unvalidated",
    `Design revision: ${revision}`,
    `${included.size} generated configuration inputs. Omitted devices: ${omitted.join(", ") || "none"}.`,
    "These files are derived from generated design commands, not observed running configurations. Check parsing and coverage, replace with lab-observed configurations where needed, and run independent queries before interpreting results.",
    "Guided features, omitted devices, VPNs and unsupported functions may make the snapshot incomplete.",
    "Unzip and run python3 lab-runner.py with pybatfish and a local Batfish service. It queries file parse status and initialization issues. Network Studio has not run the analysis.",
    "Import LAB-REPORT.json with LAB-MANIFEST.json into Studio. Parsing results do not prove reachability or hardware support.",
    "Documentation: https://batfish.readthedocs.io/en/latest/formats.html",
  ].join("\n"));
  files["lab-runner.py"] = strToU8(labRunner);
  files["LAB-MANIFEST.json"] = strToU8(await makeLabPlan("batfish", revision, devices, files));
  return zipSync(files);
}
