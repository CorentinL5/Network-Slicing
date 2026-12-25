import type { Device } from "./model.ts";
import { prepareDeployment } from "./configurations.ts";

/** Prepare a standalone preview. Network-wide checks still require the project topology. */
export function buildDeviceQuickPreview(device: Device) {
  const preparation = prepareDeployment({
    nodes: [{ id: "preview", type: "device", position: { x: 0, y: 0 }, data: device }],
    edges: [],
  });
  const entry = preparation.devices[0];
  const errors = preparation.findings.filter(finding => finding.severity === "error").map(finding => finding.message);
  return {
    configuration: errors.length ? undefined : entry?.configuration,
    compatibility: entry?.compatibility,
    checks: entry?.checks ?? [],
    errors,
  };
}
