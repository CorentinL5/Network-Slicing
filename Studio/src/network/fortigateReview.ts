import { ipv4ToNumber, numberToIpv4, subnetMask, type Device } from "./model.ts";
import { validateHost } from "./validation.ts";

export interface FortigateInterfaceBaseline {
  name: string;
  status?: "up" | "down";
  mode?: string;
  ip?: string;
  prefix?: number;
}
export interface FortigateBaseline {
  hostname?: string;
  interfaces: FortigateInterfaceBaseline[];
  ignoredLines: number;
}
export interface FortigateSelection {
  hostname?: boolean;
  interfaces: Record<string, { status?: boolean; address?: boolean }>;
}
export interface FortigateReview {
  changes: { field: string; before: string; after: string }[];
  forward: string;
  rollback: string;
}
const validHost = (value: string) => /^[a-zA-Z][a-zA-Z0-9_-]{0,62}$/.test(value);
const validPort = (value: string) => /^port[1-4]$/.test(value);

function maskPrefix(mask: string): number {
  const value = ipv4ToNumber(mask);
  const bits = value.toString(2).padStart(32, "0");
  if (!/^1*0*$/.test(bits)) throw new Error("Masque IPv4 non contigu.");
  return bits.indexOf("0") < 0 ? 32 : bits.indexOf("0");
}
function parseIp(value: string): { ip: string; prefix: number } {
  const parts = value.split(/\s+/);
  if (parts.length !== 2) throw new Error("Adresse ou masque FortiGate invalide.");
  const ip = numberToIpv4(ipv4ToNumber(parts[0]));
  if (ip !== parts[0]) throw new Error("Adresse IPv4 non canonique.");
  return { ip, prefix: maskPrefix(parts[1]) };
}

/**
 * Read only whitelisted fields from top-level FortiOS CLI sections.
 * The returned object never contains unknown commands or their values.
 */
export function parseFortigateBaseline(text: string): FortigateBaseline {
  if (text.length > 5_000_000) throw new Error("Configuration trop volumineuse.");
  const result: FortigateBaseline = { interfaces: [], ignoredLines: 0 };
  const stack: { section: string; entry?: FortigateInterfaceBaseline; edited?: boolean }[] = [];
  const sections = new Set<string>();
  const fields = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const config = /^config\s+(.+)$/.exec(line);
    if (config) {
      const section = config[1];
      if (!stack.length && ["system global", "system interface"].includes(section)) {
        if (sections.has(section)) throw new Error("Section FortiGate dupliquée ou contexte ambigu.");
        sections.add(section);
      }
      stack.push({ section });
      continue;
    }
    if (line === "end") {
      if (!stack.length || stack.at(-1)?.edited) throw new Error("Structure FortiGate invalide.");
      stack.pop(); continue;
    }
    const frame = stack.at(-1);
    if (line.startsWith("edit ")) {
      if (!frame || frame.edited) throw new Error("Structure FortiGate invalide.");
      frame.edited = true;
      if (stack.length === 1 && frame.section === "system interface") {
        const match = /^edit\s+(?:"([^"]+)"|([^\s"]+))$/.exec(line);
        const name = match?.[1] ?? match?.[2];
        if (name && validPort(name)) {
          if (result.interfaces.some(item => item.name === name)) throw new Error("Interface FortiGate dupliquée.");
          frame.entry = { name };
          result.interfaces.push(frame.entry);
        }
      }
      continue;
    }
    if (line === "next") {
      if (!frame?.edited) throw new Error("Structure FortiGate invalide.");
      frame.edited = false; frame.entry = undefined; continue;
    }
    if (stack.length === 1 && frame &&
        ((frame.section === "system global" && /^unset\s+hostname(?:\s|$)/.test(line)) ||
         (frame.section === "system interface" && frame.entry && /^unset\s+(status|mode|ip)(?:\s|$)/.test(line))))
      throw new Error("Champ initial non défini. Fournissez une valeur explicite.");
    const setting = /^set\s+(hostname|status|mode|ip)\s+(.+)$/.exec(line);
    if (stack.length === 1 && frame && setting) {
      const [, key, value] = setting;
      const global = frame.section === "system global" && !frame.edited && key === "hostname";
      const port = frame.section === "system interface" && frame.entry && ["status", "mode", "ip"].includes(key);
      if (global || port) {
        const field = (global ? "global" : frame.entry!.name) + ":" + key;
        if (fields.has(field)) throw new Error("Champ FortiGate dupliqué.");
        fields.add(field);
        if (global) {
          const hostname = value.replace(/^"([^"]+)"$/, "$1");
          if (!validHost(hostname)) throw new Error("Nom FortiGate non pris en charge.");
          result.hostname = hostname;
        } else if (frame.entry) {
          if (key === "status") {
            if (value !== "up" && value !== "down") throw new Error("État FortiGate non pris en charge.");
            frame.entry.status = value;
          } else if (key === "mode") {
            if (!/^[a-z-]+$/.test(value)) throw new Error("Mode FortiGate non pris en charge.");
            frame.entry.mode = value;
          } else {
            const parsed = parseIp(value);
            frame.entry.ip = parsed.ip; frame.entry.prefix = parsed.prefix;
          }
        }
        continue;
      }
    }
    result.ignoredLines++;
  }
  if (stack.length || !sections.size) throw new Error("Configuration FortiGate incomplète ou sans section prise en charge.");
  return result;
}

/** Generate targeted commands only for explicitly selected, reversible fields. */
export function reviewFortigate(baseline: FortigateBaseline, desired: Device, selection: FortigateSelection): FortigateReview {
  if (desired.vendor !== "fortinet" || desired.kind !== "firewall" ||
      (desired.firmware && !/^7\.4(?:\.\d+)?$/.test(desired.firmware)))
    throw new Error("Ce contrôle cible FortiGate FortiOS 7.4.");
  const changes: FortigateReview["changes"] = [];
  const forward: string[] = [], rollback: string[] = [];
  if (selection.hostname) {
    if (!baseline.hostname || !validHost(baseline.hostname) || !validHost(desired.hostname))
      throw new Error("Le nom initial et le nom proposé doivent être connus et valides.");
    if (baseline.hostname !== desired.hostname) {
      changes.push({ field: "Nom d’hôte", before: baseline.hostname, after: desired.hostname });
      forward.push("config system global", " set hostname " + desired.hostname, "end");
      rollback.push("config system global", " set hostname " + baseline.hostname, "end");
    }
  }
  for (const [name, selected] of Object.entries(selection.interfaces)) {
    if (!selected.status && !selected.address) continue;
    const old = baseline.interfaces.find(item => item.name === name);
    const port = desired.ports.find(item => item.name === name);
    if (!validPort(name) || !old || !port || port.mode !== "routed")
      throw new Error("Interface absente ou non prise en charge : " + name);
    const next: string[] = [], previous: string[] = [];
    if (selected.status) {
      if (!old.status) throw new Error("État initial inconnu pour " + name);
      const status = port.enabled ? "up" : "down";
      if (old.status !== status) {
        changes.push({ field: name + " · état", before: old.status, after: status });
        next.push(" set status " + status); previous.push(" set status " + old.status);
      }
    }
    if (selected.address) {
      if (old.mode !== "static" || !old.ip || old.prefix === undefined || !port.address)
        throw new Error("Adresse statique initiale et nouvelle adresse requises pour " + name);
      validateHost(port.address, port.prefix);
      if (numberToIpv4(ipv4ToNumber(port.address)) !== port.address)
        throw new Error("Adresse IPv4 non canonique.");
      const after = port.address + "/" + port.prefix, before = old.ip + "/" + old.prefix;
      if (before !== after) {
        changes.push({ field: name + " · IPv4", before, after });
        next.push(" set ip " + port.address + " " + subnetMask(port.prefix));
        previous.push(" set ip " + old.ip + " " + subnetMask(old.prefix));
      }
    }
    if (next.length) {
      forward.push("config system interface", " edit " + name, ...next, " next", "end");
      rollback.push("config system interface", " edit " + name, ...previous, " next", "end");
    }
  }
  const script = (lines: string[]) => lines.length ? lines.join("\n") + "\n" : "";
  return { changes, forward: script(forward), rollback: script(rollback) };
}
