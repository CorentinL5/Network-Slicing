import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTemplate, defaultsFor, sectorScenarios } from "../src/network/templates.ts";
import { generateConfigurations } from "../src/network/configurations.ts";
import { importProject, exportProject } from "../src/network/projects.ts";
import { auditTopology } from "../src/network/audit.ts";

for (const scenario of sectorScenarios) {
  test(`${scenario} creates a separate sector network and generates valid files`, () => {
    const topology = buildTemplate(defaultsFor(scenario));
    const firewalls = topology.nodes.filter(node => node.data.kind === "firewall");
    assert.equal(firewalls.length, scenario === "campus" ? 2 : 1);
    for (const firewall of firewalls) {
      const port = firewall.data.ports[3];
      assert.equal(port.enabled, true);
      assert.match(port.address, /\.40\.1$/);
      assert.ok(topology.edges.some(edge => edge.source === firewall.id && edge.sourceHandle === port.name));
      const policies = firewall.data.firewall!.policies.filter(policy => policy.from === port.name);
      assert.equal(policies.length, ["hotel", "retail"].includes(scenario) ? 1 : 0);
    }
    assert.equal(generateConfigurations(topology).length, topology.nodes.length);
    assert.equal(auditTopology(topology).filter(issue => issue.severity === "critical").length, 0);
    const project = { id: "p", name: scenario, topology };
    assert.deepEqual(importProject(exportProject(project)).topology, JSON.parse(exportProject(project)).project.topology);
  });
  test(`${scenario} refuses to reuse its reserved port for DMZ`, () => {
    assert.throws(() => buildTemplate({ ...defaultsFor(scenario), dmz: true }), /quatrième port/);
  });
}
