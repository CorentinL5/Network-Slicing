import { test } from "node:test";
import assert from "node:assert/strict";
import { strFromU8, unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { buildTemplate, defaultsFor } from "../src/network/templates.ts";
import { buildDiagram, diagramSvg } from "../src/network/diagrams.ts";
import { diagramPdf } from "../src/network/diagramPdf.ts";
import { createFlowIntent, policyMatrix } from "../src/network/flowPolicies.ts";
import { exportBatfish, exportContainerlab, type LabMapping } from "../src/network/labExchange.ts";

const project = () => ({ id: "v7", name: "Test <&>", topology: buildTemplate(defaultsFor("office")) });

test("network diagram escapes design text and exports landscape PDF", async () => {
  const design = project();
  const diagram = buildDiagram(design, "routing");
  assert.equal(diagram.nodes.length, design.topology.nodes.length);
  assert.equal(diagram.links.length, design.topology.edges.length);
  const svg = diagramSvg(diagram);
  assert.match(svg, /Test &lt;&amp;&gt;/);
  assert.match(svg, /Link register/);
  const pdf = await PDFDocument.load(await diagramPdf(diagram, "A3"));
  assert.ok(pdf.getPageCount() >= 1);
  assert.ok(pdf.getPage(0).getWidth() > pdf.getPage(0).getHeight());
});

test("guided policy is scoped and checks earlier rules", () => {
  const design = project();
  const fw = design.topology.nodes.find(node => node.data.vendor === "fortinet")!.data;
  const intent = { name: "Additional-SSH", from: "port2", to: "port1", action: "accept" as const, services: ["SSH" as const], internet: true, nat: true };
  const proposal = createFlowIntent(fw, intent);
  assert.equal(proposal.policy.source, "LAN");
  assert.equal(proposal.policy.destination, "all");
  assert.equal(proposal.firewall.policies.length, fw.firewall!.policies.length + 1);
  assert.throws(() => createFlowIntent(fw, { ...intent, services: ["HTTPS"] }), /already covers/);
  assert.throws(() => createFlowIntent(fw, { ...intent, from: "port1", to: "port2", internet: false, nat: false }), /inbound publication/);
  assert.ok(policyMatrix(design.topology).some(row => row.rule === "LAN-Web"));
});

test("lab exports require explicit interfaces and keep reference scripts separate", async () => {
  const design = project();
  const mappings: Record<string, LabMapping> = {};
  for (const node of design.topology.nodes) {
    const ports = design.topology.edges.flatMap(edge => edge.source === node.id ? [edge.sourceHandle!] : edge.target === node.id ? [edge.targetHandle!] : []);
    mappings[node.id] = { kind: "linux", image: "example/lab:1", ports: Object.fromEntries(ports.map((port, index) => [port, "eth" + (index + 1)])) };
  }
  await assert.rejects(exportContainerlab(design, {}), /authorized image/);
  const files = unzipSync(await exportContainerlab(design, mappings));
  const yaml = strFromU8(files["network-studio.clab.yml"]);
  assert.match(yaml, /endpoints:/);
  assert.doesNotMatch(yaml, /startup-config/);
  assert.ok(Object.keys(files).some(name => name.startsWith("reference-configs/")));
  const batfish = unzipSync(await exportBatfish(design));
  assert.ok(batfish["snapshot/batfish/layer1_topology.json"]);
  assert.match(strFromU8(batfish["README.md"]), /unvalidated/);
});
