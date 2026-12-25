export interface AgentCommandReport {
  command: string;
  status: string;
  stdout: string;
  stderr: string;
  truncated: boolean;
}
export interface AgentTargetReport {
  name: string;
  address: string;
  vendor: "cisco-ios" | "fortios";
  status: string;
  commands: AgentCommandReport[];
}
export interface AgentReport {
  collectedAt: string;
  targets: AgentTargetReport[];
}
export const MAX_AGENT_REPORT_BYTES = 16 * 1024 * 1024;
const targetStatuses = new Set([
  "ok",
  "partial",
  "invalid_target",
  "known_hosts_unavailable",
  "authentication_unavailable",
  "connection_failed",
  "ssh_handshake_failed",
]);
const commandStatuses = new Set([
  "ok",
  "timeout",
  "output_truncated",
  "command_failed",
]);
const allowedCommands = {
  "cisco-ios": new Set([
    "show version",
    "show ip interface brief",
    "show vlan brief",
    "show lldp neighbors detail",
    "show cdp neighbors detail",
  ]),
  fortios: new Set([
    "get system status",
    "get system interface physical",
    "get router info routing-table all",
  ]),
};

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function fail(): never {
  throw new Error("Rapport d’agent invalide ou version non prise en charge.");
}

/** Treat report contents as untrusted text and keep only declared fields. */
export function readAgentReport(source: string): AgentReport {
  if (
    source.length > MAX_AGENT_REPORT_BYTES ||
    new TextEncoder().encode(source).length > MAX_AGENT_REPORT_BYTES
  )
    throw new Error("Rapport d’agent trop volumineux.");
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    fail();
  }
  if (
    !record(value) ||
    value.version !== 1 ||
    typeof value.collectedAt !== "string" ||
    !Number.isFinite(Date.parse(value.collectedAt)) ||
    !Array.isArray(value.targets) ||
    value.targets.length > 32
  )
    fail();
  const targets: AgentTargetReport[] = value.targets.map((target: unknown) => {
    if (
      !record(target) ||
      typeof target.name !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(target.name) ||
      typeof target.address !== "string" ||
      target.address.length > 260 ||
      /\s/.test(target.address) ||
      [...target.address].some((character) => character.charCodeAt(0) < 32) ||
      (target.vendor !== "cisco-ios" && target.vendor !== "fortios") ||
      typeof target.status !== "string" ||
      !targetStatuses.has(target.status) ||
      !Array.isArray(target.commands) ||
      target.commands.length > 6
    )
      fail();
    const vendor = target.vendor;
    const commands: AgentCommandReport[] = target.commands.map(
      (command: unknown) => {
        if (
          !record(command) ||
          typeof command.command !== "string" ||
          !allowedCommands[vendor].has(command.command) ||
          typeof command.status !== "string" ||
          !commandStatuses.has(command.status) ||
          (command.stdout !== undefined &&
            typeof command.stdout !== "string") ||
          (command.stderr !== undefined &&
            typeof command.stderr !== "string") ||
          (command.truncated !== undefined &&
            typeof command.truncated !== "boolean")
        )
          fail();
        const stdout = typeof command.stdout === "string" ? command.stdout : "";
        const stderr = typeof command.stderr === "string" ? command.stderr : "";
        if (stdout.length + stderr.length > 65_536) fail();
        return {
          command: command.command,
          status: command.status,
          stdout,
          stderr,
          truncated: command.truncated === true,
        };
      },
    );
    if (
      new Set(commands.map((command) => command.command)).size !==
      commands.length
    )
      fail();
    return {
      name: target.name,
      address: target.address,
      vendor,
      status: target.status,
      commands,
    };
  });
  if (new Set(targets.map((target) => target.name)).size !== targets.length)
    fail();
  return { collectedAt: value.collectedAt, targets };
}
