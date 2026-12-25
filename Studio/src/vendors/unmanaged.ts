import type { Device, DeviceKind, VendorAdapter } from "../network/model.ts";

export const unmanagedVendorId = "generic-unmanaged";
const profiles = [
  { id: "unmanaged-5", name: "Switch non manageable · 5 ports", kind: "switch" as const },
  { id: "unmanaged-8", name: "Switch non manageable · 8 ports", kind: "switch" as const },
];

function createDevice(kind: DeviceKind, hostname: string, profile = "unmanaged-5"): Device {
  const selected = profiles.find((entry) => entry.id === profile);
  if (kind !== "switch" || !selected)
    throw new Error("Profil de switch non manageable inconnu.");
  const count = profile === "unmanaged-5" ? 5 : 8;
  return {
    vendor: unmanagedVendorId,
    kind,
    hostname,
    model: selected.name,
    vlans: [],
    ports: Array.from({ length: count }, (_, index) => ({
      name: `Port${index + 1}`,
      mode: "access",
      vlan: 1,
      allowedVlans: "1",
      address: "",
      prefix: 24,
      enabled: true,
    })),
  };
}

function generate(device: Device) {
  const selected = profiles.find((entry) => entry.name === device.model);
  if (device.vendor !== unmanagedVendorId || device.kind !== "switch" || !selected)
    throw new Error("Profil de switch non manageable inconnu.");
  if (!/^[a-zA-Z][a-zA-Z0-9-]{0,62}$/.test(device.hostname))
    throw new Error("Nom de switch invalide.");
  const expected = createDevice("switch", device.hostname, selected.id);
  if (
    device.vlans.length || device.management || device.services || device.firewall ||
    device.routes?.length || device.dhcpPools?.length || device.ospf || device.bgp ||
    device.vrrp?.length || device.acls?.length || device.nat || device.stp ||
    device.bundles?.length || device.ssids?.length ||
    device.ports.length !== expected.ports.length ||
    device.ports.some((port, index) =>
      port.name !== expected.ports[index].name || port.mode !== "access" ||
      port.vlan !== 1 || port.allowedVlans !== "1" || !port.enabled ||
      port.address || port.gateway || port.dhcp || port.ipv6 || port.subinterfaces?.length ||
      port.ospfArea !== undefined || port.natRole || port.aclIn || port.portfast ||
      port.zone || port.dhcpRelay || port.nativeVlan !== undefined
    )
  ) throw new Error("Un switch non manageable ne permet pas de configurer les ports, les VLAN ou les services réseau.");
  const instructions = "Vérifiez l’alimentation, le câblage et les voyants. Testez la connectivité entre les équipements autorisés.";
  return {
    filename: `${device.hostname}.md`,
    instructions,
    text: [
      `# Installation de ${device.hostname}`,
      "",
      `Profil générique : ${selected.name}.`,
      "Aucun script ni réglage logiciel n’est disponible pour ce profil.",
      "",
      "1. Vérifiez la fiche du matériel et son alimentation.",
      "2. Raccordez les câbles selon le plan de câblage du projet.",
      "3. Vérifiez les voyants de liaison puis testez la connectivité autorisée.",
      "4. Évitez les boucles de câblage. Ce modèle ne simule pas de protection contre les boucles.",
      "",
      "Le modèle logique transmet les trames sans modifier leur marquage. Il ne crée aucune séparation VLAN.",
      "Vérifiez sur la fiche du matériel la prise en charge des trames marquées et de leur taille avant usage.",
      "",
    ].join("\n"),
  };
}

export const unmanagedAdapter: VendorAdapter = {
  id: unmanagedVendorId,
  name: "Générique non manageable",
  deviceKinds: ["switch"],
  profiles,
  createDevice,
  generate,
};
