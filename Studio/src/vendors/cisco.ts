import {
  ipv4ToNumber,
  subnetMask,
  type Device,
  type DeviceKind,
  type Port,
  type VendorAdapter,
} from "../network/model.ts";

function port(name: string, mode: Port["mode"]): Port {
  return {
    name,
    mode,
    vlan: 1,
    allowedVlans: "1",
    address: "",
    prefix: 24,
    enabled: false,
  };
}
function validVlan(id: number) {
  return (
    Number.isInteger(id) && id >= 1 && id <= 4094 && (id < 1002 || id > 1005)
  );
}
function createDevice(kind: DeviceKind, hostname: string): Device {
  const ports =
    kind === "switch"
      ? Array.from({ length: 8 }, (_, i) =>
          port(`GigabitEthernet1/0/${i + 1}`, "access"),
        )
      : kind === "router"
        ? [
            port("GigabitEthernet0/0/0", "routed"),
            port("GigabitEthernet0/0/1", "routed"),
          ]
        : [port("Ethernet0", "routed")];
  return { kind, hostname, vendor: "cisco", ports, vlans: [] };
}
function generate(device: Device) {
  if (device.kind === "pc")
    throw new Error(
      "Un poste client ne génère pas de configuration Cisco IOS.",
    );
  if (!/^[a-zA-Z][a-zA-Z0-9-]{0,62}$/.test(device.hostname))
    throw new Error("Nom d’équipement invalide.");
  const lines = ["enable", "configure terminal", `hostname ${device.hostname}`];
  const vlanIds = new Set([1]);
  if (device.kind === "switch") {
    for (const vlan of device.vlans) {
      if (
        !validVlan(vlan.id) ||
        vlanIds.has(vlan.id) ||
        !/^[a-zA-Z0-9_-]{1,32}$/.test(vlan.name)
      )
        throw new Error(`VLAN invalide ou dupliqué : ${vlan.id}`);
      vlanIds.add(vlan.id);
      lines.push(`vlan ${vlan.id}`, ` name ${vlan.name}`, " exit");
    }
  }
  for (const p of device.ports) {
    if (!/^GigabitEthernet\d+(?:\/\d+){1,2}$/.test(p.name))
      throw new Error(`Interface invalide : ${p.name}`);
    lines.push(`interface ${p.name}`);
    if (device.kind === "switch") {
      if (p.mode === "access") {
        if (!vlanIds.has(p.vlan))
          throw new Error(`${p.name} : créez d’abord le VLAN ${p.vlan}.`);
        lines.push(
          " switchport mode access",
          ` switchport access vlan ${p.vlan}`,
        );
      } else if (p.mode === "trunk") {
        const allowed = p.allowedVlans.split(",").map((value) => value.trim());
        if (
          allowed.some(
            (value) => !/^\d+$/.test(value) || !vlanIds.has(Number(value)),
          )
        )
          throw new Error(`${p.name} : liste de VLAN autorisés invalide.`);
        lines.push(
          " switchport mode trunk",
          ` switchport trunk allowed vlan ${allowed.join(",")}`,
        );
      } else
        throw new Error(
          "Le profil switch de niveau 2 accepte les modes access et trunk.",
        );
    } else if (p.address) {
      ipv4ToNumber(p.address);
      lines.push(` ip address ${p.address} ${subnetMask(p.prefix)}`);
    }
    lines.push(p.enabled ? " no shutdown" : " shutdown", " exit");
  }
  lines.push("end", "copy running-config startup-config");
  return { filename: `${device.hostname}.txt`, text: lines.join("\n") + "\n" };
}
export const ciscoAdapter: VendorAdapter = {
  id: "cisco",
  name: "Cisco IOS / IOS XE",
  deviceKinds: ["switch", "router", "pc"],
  createDevice,
  generate,
};
