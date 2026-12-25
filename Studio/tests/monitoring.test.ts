import { test } from "node:test";
import assert from "node:assert/strict";
import {
  validateMonitorReport,
  monitoringStatus,
  formatRate,
} from "../src/network/monitoring.ts";
import { discoverNeighbors, proposeLinks } from "../src/network/discovery.ts";
import { ciscoAdapter } from "../src/vendors/cisco.ts";
import type { Topology } from "../src/network/projects.ts";
import type { AgentReport } from "../src/network/agentReport.ts";

test("monitor reports distinguish old data, failed targets and partial counters", () => {
  const raw = {
    version: 5,
    kind: "monitor",
    collectedAt: "2026-12-25T00:00:00Z",
    intervalSeconds: 60,
    targets: [
      {
        name: "SW1",
        address: "192.0.2.1:161",
        status: "partial",
        consecutiveFailures: 0,
        alert: false,
        ports: [
          {
            index: 1,
            status: "unknown",
            inOctets: "18446744073709551615",
            outBps: 0,
          },
        ],
      },
    ],
  };
  const report = validateMonitorReport(raw);
  assert.equal(
    monitoringStatus(report, report.targets[0], Date.parse(raw.collectedAt)),
    "partial",
  );
  assert.equal(
    monitoringStatus(
      report,
      report.targets[0],
      Date.parse(raw.collectedAt) + 200_000,
    ),
    "stale",
  );
  assert.equal(formatRate(0), "0 bit/s");
  assert.equal(formatRate(undefined), "—");
  assert.throws(() =>
    validateMonitorReport({ ...raw, kind: "monitor-metrics" }, true),
  );
});

test("LLDP/CDP observations propose links only for unique free existing ports", () => {
  const a = ciscoAdapter.createDevice("switch", "SW1"),
    b = ciscoAdapter.createDevice("switch", "SW2");
  const topology: Topology = {
    nodes: [
      { id: "a", type: "device", position: { x: 0, y: 0 }, data: a },
      { id: "b", type: "device", position: { x: 0, y: 0 }, data: b },
    ],
    edges: [],
  };
  const report: AgentReport = {
    collectedAt: new Date().toISOString(),
    targets: [
      {
        name: "SW1",
        address: "192.0.2.1:22",
        vendor: "cisco-ios",
        status: "ok",
        commands: [
          {
            command: "show lldp neighbors detail",
            status: "ok",
            stdout:
              "Local Intf: Gi1/0/1\nPort id: Gi1/0/2\nSystem Name: SW2\n-----\n",
            stderr: "",
            truncated: false,
          },
          {
            command: "show cdp neighbors detail",
            status: "ok",
            stdout:
              "Device ID: SW2\nInterface: GigabitEthernet1/0/1, Port ID (outgoing port): GigabitEthernet1/0/2\n",
            stderr: "",
            truncated: false,
          },
        ],
      },
    ],
  };
  const observed = discoverNeighbors(report);
  assert.equal(observed.length, 2);
  const proposal = proposeLinks(topology, observed)[0];
  assert.equal(proposal.status, "proposed");
  assert.equal(proposal.evidence, 2);
  topology.edges.push({ ...proposal.edge!, id: "connected" });
  assert.equal(proposeLinks(topology, observed)[0].status, "existing");
  report.targets[0].commands[0].truncated = true;
  assert.equal(discoverNeighbors(report).length, 1);
});
