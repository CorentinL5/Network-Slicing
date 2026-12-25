import { test } from "node:test";
import assert from "node:assert/strict";
import { readAgentReport } from "../src/network/agentReport.ts";

const sample = {
  version: 1,
  collectedAt: "2026-12-25T00:00:00Z",
  targets: [
    {
      name: "SW1",
      address: "192.0.2.1:22",
      vendor: "cisco-ios",
      status: "partial",
      commands: [
        {
          command: "show version",
          status: "output_truncated",
          stdout: "sample",
          truncated: true,
        },
        {
          command: "show lldp neighbors detail",
          status: "ok",
          stdout: "sample",
        },
      ],
    },
  ],
};

test("agent report import retains only bounded declared read-only observations", () => {
  const parsed = readAgentReport(JSON.stringify({ ...sample, token: "dummy" }));
  assert.equal(parsed.targets[0].commands[0].truncated, true);
  assert.equal(
    parsed.targets[0].commands[1].command,
    "show lldp neighbors detail",
  );
  assert.doesNotMatch(JSON.stringify(parsed), /dummy/);
});

test("agent report rejects unknown commands and oversized output", () => {
  const target = sample.targets[0];
  for (const command of [
    { command: "configure terminal", status: "ok" },
    { command: "show version", status: "ok", stdout: "x".repeat(65_537) },
  ]) {
    assert.throws(
      () =>
        readAgentReport(
          JSON.stringify({
            ...sample,
            targets: [{ ...target, commands: [command] }],
          }),
        ),
      /invalide/,
    );
  }
});
