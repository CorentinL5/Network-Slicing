export interface MonitorPort {
  index: number;
  status: "up" | "down" | "unknown";
  inOctets?: string;
  outOctets?: string;
  inErrors?: string;
  outErrors?: string;
  discontinuityTicks?: number;
  inBps?: number;
  outBps?: number;
  speedBps?: number;
  counterReset?: boolean;
}
export interface MonitorTarget {
  name: string;
  address?: string;
  status: "up" | "down" | "partial";
  consecutiveFailures: number;
  alert: boolean;
  uptimeTicks?: number;
  ports: MonitorPort[];
}
export interface MonitorReport {
  version: 5;
  kind: "monitor" | "monitor-metrics";
  collectedAt: string;
  intervalSeconds: number;
  targets: MonitorTarget[];
}
export const MAX_MONITOR_BYTES = 2 * 1024 * 1024;
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function fail(): never {
  throw new Error("Rapport de supervision invalide.");
}
function fields(value: Record<string, unknown>, names: string[]) {
  if (Object.keys(value).some((key) => !names.includes(key))) fail();
}
function count(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= min &&
    value <= max
  );
}
function rate(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 1e15
  );
}
function counter(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{1,20}$/.test(value) &&
    BigInt(value) <= 18446744073709551615n
  );
}

/** Strict report boundary, also imported by the platform. */
export function validateMonitorReport(
  value: unknown,
  cloud = false,
): MonitorReport {
  if (
    !record(value) ||
    value.version !== 5 ||
    value.kind !== (cloud ? "monitor-metrics" : "monitor") ||
    typeof value.collectedAt !== "string" ||
    value.collectedAt.length > 40 ||
    !Number.isFinite(Date.parse(value.collectedAt)) ||
    !count(value.intervalSeconds, 15, 3600) ||
    !Array.isArray(value.targets) ||
    value.targets.length > 32
  )
    fail();
  fields(value, [
    "version",
    "kind",
    "collectedAt",
    "intervalSeconds",
    "targets",
  ]);
  const targets: MonitorTarget[] = value.targets.map((target: unknown) => {
    if (
      !record(target) ||
      typeof target.name !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(target.name) ||
      (target.status !== "up" &&
        target.status !== "down" &&
        target.status !== "partial") ||
      !count(target.consecutiveFailures, 0, 1e9) ||
      typeof target.alert !== "boolean" ||
      !Array.isArray(target.ports) ||
      target.ports.length > 256
    )
      fail();
    fields(target, [
      "name",
      "status",
      "consecutiveFailures",
      "alert",
      "uptimeTicks",
      "ports",
      ...(cloud ? [] : ["address"]),
    ]);
    if (
      !cloud &&
      (typeof target.address !== "string" || target.address.length > 260)
    )
      fail();
    if (
      target.uptimeTicks !== undefined &&
      !count(target.uptimeTicks, 0, 4294967295)
    )
      fail();
    const ports: MonitorPort[] = target.ports.map((port: unknown) => {
      if (
        !record(port) ||
        !count(port.index, 1, 2147483647) ||
        (port.status !== "up" &&
          port.status !== "down" &&
          port.status !== "unknown")
      )
        fail();
      fields(port, [
        "index",
        "status",
        "inOctets",
        "outOctets",
        "inErrors",
        "outErrors",
        "discontinuityTicks",
        "inBps",
        "outBps",
        "speedBps",
        "counterReset",
      ]);
      if (
        [port.inOctets, port.outOctets, port.inErrors, port.outErrors].some(
          (item) => item !== undefined && !counter(item),
        ) ||
        [port.inBps, port.outBps, port.speedBps].some(
          (item) => item !== undefined && !rate(item),
        ) ||
        (port.discontinuityTicks !== undefined &&
          !count(port.discontinuityTicks, 0, 4294967295)) ||
        (port.counterReset !== undefined &&
          typeof port.counterReset !== "boolean")
      )
        fail();
      return port as unknown as MonitorPort;
    });
    if (new Set(ports.map((port) => port.index)).size !== ports.length) fail();
    return {
      name: target.name,
      ...(cloud ? {} : { address: target.address as string }),
      status: target.status,
      consecutiveFailures: target.consecutiveFailures,
      alert: target.alert,
      uptimeTicks: target.uptimeTicks as number | undefined,
      ports,
    };
  });
  if (new Set(targets.map((target) => target.name)).size !== targets.length)
    fail();
  return {
    version: 5,
    kind: cloud ? "monitor-metrics" : "monitor",
    collectedAt: value.collectedAt,
    intervalSeconds: value.intervalSeconds,
    targets,
  };
}

export function readMonitorReport(source: string): MonitorReport {
  if (
    source.length > MAX_MONITOR_BYTES ||
    new TextEncoder().encode(source).length > MAX_MONITOR_BYTES
  )
    fail();
  return validateMonitorReport(JSON.parse(source));
}
export function monitoringStatus(
  report: MonitorReport,
  target: MonitorTarget,
  now = Date.now(),
) {
  const age = now - Date.parse(report.collectedAt);
  if (age < -60_000 || age > report.intervalSeconds * 3_000) return "stale";
  return target.status;
}
export function formatRate(value: number | undefined) {
  if (value === undefined) return "—";
  if (value >= 1e9) return `${(value / 1e9).toFixed(2)} Gbit/s`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(2)} Mbit/s`;
  if (value >= 1e3) return `${(value / 1e3).toFixed(1)} kbit/s`;
  return `${value.toFixed(0)} bit/s`;
}
