import type { Device, DeviceKind, VendorAdapter } from "../network/model.ts";
import { hasValidGenericPorts } from "../network/portLayouts.ts";

export type Capability =
  | "ipv4"
  | "vlan"
  | "trunk"
  | "interVlan"
  | "staticRoutes"
  | "dhcp"
  | "ospf"
  | "acl"
  | "nat"
  | "stp"
  | "lag"
  | "ipv6"
  | "bgp"
  | "vrrp"
  | "wifi"
  | "firewall"
  | "vpn"
  | "vrf"
  | "sdwan"
  | "dhcpv6"
  | "dns"
  | "ad"
  | "radius"
  | "ntp"
  | "snmp"
  | "syslog";

export type CapabilityMode = "generated" | "guided";
export type OutputKind = "cli" | "script" | "guide" | "none";

interface CapabilityDeclaration {
  output: OutputKind;
  features: Partial<Record<Capability, CapabilityMode>>;
  note: string;
  firmwarePattern?: RegExp;
}

export interface VendorCapabilityProfile {
  vendorId: string;
  vendorName: string;
  kind: DeviceKind;
  profileId?: string;
  name: string;
  modelName?: string;
  declaredProfile: boolean;
  output: OutputKind;
  features: Partial<Record<Capability, CapabilityMode>>;
  note: string;
}

const switchFeatures = { vlan: "generated", trunk: "generated" } as const;
const routerFeatures = { ipv4: "generated" } as const;
const controllerFeatures = { vlan: "guided", trunk: "guided", ipv4: "guided" } as const;
const declarations: Record<
  string,
  Partial<Record<DeviceKind, CapabilityDeclaration>>
> = {
  "generic-unmanaged": {
    switch: {
      output: "guide",
      features: {},
      note: "Profil matériel générique sans interface de gestion. Le modèle logique transmet les trames sans modifier leur marquage. Vérifiez la fiche du matériel, notamment pour les trames marquées et leur taille.",
    },
  },
  huawei: {
    switch: {
      output: "cli",
      features: switchFeatures,
      note: "VRP L2 générique, huit ports de laboratoire. Configuration initiale requise. Vérifiez le modèle et la version avant application.",
    },
  },
  h3c: {
    switch: {
      output: "cli",
      features: switchFeatures,
      note: "Comware L2 générique, huit ports de laboratoire. Configuration initiale requise. Vérifiez le modèle et la version avant application.",
    },
  },
  cisco: {
    switch: {
      output: "cli",
      features: {
        ...switchFeatures,
        stp: "generated",
        lag: "generated",
        ntp: "generated",
        syslog: "generated",
        snmp: "guided",
      },
      note: "Catalyst L2, selon le profil IOS XE. SNMPv3 nécessite une saisie locale des secrets.",
    },
    router: {
      output: "cli",
      features: {
        ...routerFeatures,
        interVlan: "generated",
        staticRoutes: "generated",
        dhcp: "generated",
        ospf: "generated",
        acl: "generated",
        nat: "generated",
        ipv6: "generated",
        dhcpv6: "generated",
        vrf: "generated",
        bgp: "generated",
        vrrp: "generated",
        ntp: "generated",
        syslog: "generated",
        snmp: "guided",
      },
      note: "IOS / IOS XE. Les fonctions dépendent du modèle et de la licence. SNMPv3 exige une saisie locale des secrets.",
    },
    pc: {
      output: "none",
      features: {},
      note: "Poste de topologie et de simulation. Aucun script IOS.",
    },
  },
  aruba: {
    switch: {
      output: "cli",
      features: switchFeatures,
      note: "AOS-CX 10.13, ports L2 avec VLAN natif et liste explicite des VLAN autorisés.",
      firmwarePattern: /^10\.13(?:\.\d+)*$/,
    },
  },
  juniper: {
    switch: {
      output: "cli",
      features: switchFeatures,
      note: "Junos EX avec syntaxe ELS, huit ports de laboratoire.",
    },
  },
  alcatel: {
    switch: {
      output: "cli",
      features: switchFeatures,
      note: "OmniSwitch AOS 8, ports L2 avec VLAN natif et VLAN marqués.",
      firmwarePattern: /^8(?:\.\d+)*$/,
    },
  },
  mikrotik: {
    router: {
      output: "cli",
      features: { ...routerFeatures, staticRoutes: "generated", interVlan: "generated", dhcp: "generated" },
      note: "RouterOS 7 stable, quatre ports Ethernet routés indépendants, sous-interfaces VLAN IPv4, DHCP local et routes statiques. Vérifier les bridges et le filtrage.",
      firmwarePattern: /^7\.\d+(?:\.\d+)?$/,
    },
  },
  fortinet: {
    firewall: {
      output: "cli",
      features: {
        ...routerFeatures,
        staticRoutes: "generated",
        dhcp: "generated",
        ospf: "generated",
        firewall: "generated",
        nat: "generated",
        vpn: "guided",
        sdwan: "guided",
        ntp: "generated",
        syslog: "generated",
        snmp: "guided",
      },
      note: "FortiOS 7.4, FortiGate générique à quatre ports. VPN et secrets SNMPv3 à configurer localement.",
      firmwarePattern: /^7\.4(?:\.\d+)?$/,
    },
  },
  unifi: {
    switch: {
      output: "guide",
      features: controllerFeatures,
      note: "Instructions pour UniFi Network. Les libellés dépendent de la version du contrôleur.",
    },
    ap: {
      output: "guide",
      features: { ...controllerFeatures, wifi: "guided" },
      note: "Instructions UniFi Network. Les secrets Wi-Fi et RADIUS se saisissent dans le contrôleur.",
    },
  },
  omada: {
    switch: {
      output: "guide",
      features: controllerFeatures,
      note: "Instructions pour Omada Controller. Les libellés dépendent de la version.",
    },
    ap: {
      output: "guide",
      features: { ...controllerFeatures, wifi: "guided" },
      note: "Instructions Omada. Les secrets Wi-Fi et RADIUS se saisissent dans le contrôleur.",
    },
  },
  servers: {
    server: {
      output: "script",
      features: {
        ...routerFeatures,
        dhcp: "generated",
        dns: "generated",
        ad: "guided",
        radius: "guided",
        ntp: "generated",
        snmp: "guided",
        syslog: "generated",
      },
      note: "Windows Server ou Debian. AD DS nécessite Windows Server. RADIUS et SNMP demandent une configuration locale.",
    },
    nas: {
      output: "guide",
      features: {
        ...routerFeatures,
        dns: "guided",
        radius: "guided",
        ntp: "guided",
        snmp: "guided",
        syslog: "guided",
      },
      note: "NAS Linux générique. Vérifiez le système et les services disponibles sur le NAS.",
    },
  },
};

/** Describe the generators currently registered. Features indicate a limited implemented subset. */
export function getVendorCapabilityCatalog(
  registry: Record<string, VendorAdapter>,
): VendorCapabilityProfile[] {
  return Object.values(registry).flatMap((adapter) =>
    adapter.deviceKinds.flatMap((kind) => {
      const declaration = declarations[adapter.id]?.[kind];
      const profiles =
        adapter.profiles?.filter((profile) => profile.kind === kind) ?? [];
      const entries = profiles.length
        ? profiles
        : [{ id: undefined, name: `${adapter.name} · profil générique`, kind }];
      return entries.map((profile) => {
        const sample = adapter.createDevice(kind, "Example", profile.id);
        return {
          vendorId: adapter.id,
          vendorName: adapter.name,
          kind,
          profileId: profile.id,
          name: profile.name,
          modelName: sample.model,
          declaredProfile: Boolean(profile.id),
          output: declaration?.output ?? "none",
          features: declaration?.features ?? {},
          note:
            declaration?.note ??
            "Capacités non déclarées. Vérifiez le générateur avant utilisation.",
        };
      });
    }),
  );
}

export interface CompatibilityAssessment {
  status: "declared" | "generic" | "unknown" | "unsupported";
  versionStatus: "missing" | "target" | "outside" | "unchecked";
  profile?: VendorCapabilityProfile;
  messages: string[];
}

/** Assess declared compatibility only. Hardware and firmware are not verified by this function. */
export function assessDeviceCompatibility(
  device: Device,
  registry: Record<string, VendorAdapter>,
): CompatibilityAssessment {
  const adapter = registry[device.vendor];
  const pattern = declarations[device.vendor]?.[device.kind]?.firmwarePattern;
  const versionStatus: CompatibilityAssessment["versionStatus"] = !device.firmware?.trim()
    ? "missing" : !pattern ? "unchecked" : pattern.test(device.firmware) ? "target" : "outside";
  if (!adapter || !adapter.deviceKinds.includes(device.kind)) {
    return {
      status: "unsupported",
      versionStatus,
      messages: ["Constructeur ou type d’équipement absent du catalogue."],
    };
  }
  const profiles = getVendorCapabilityCatalog({ [adapter.id]: adapter }).filter(
    (profile) => profile.kind === device.kind,
  );
  const profile = profiles.find(
    (entry) => entry.modelName && entry.modelName === device.model,
  );
  if (versionStatus === "outside") {
    return {
      status: "unsupported",
      versionStatus,
      messages: [device.vendor === "fortinet" ? "Le générateur FortiGate cible FortiOS 7.4." : device.vendor === "aruba" ? "Le générateur Aruba cible AOS-CX 10.13." : device.vendor === "alcatel" ? "Le générateur OmniSwitch cible AOS 8." : "Le générateur cible RouterOS 7 stable."],
    };
  }
  if (profile?.declaredProfile) {
    return {
      status: "declared",
      versionStatus,
      profile,
      messages: [
        "Profil déclaré. Vérifiez la version et les fonctions sur le matériel cible.",
      ],
    };
  }
  if (hasValidGenericPorts(device) && profiles.length) {
    const generic = profiles.find((entry) => !entry.declaredProfile) ?? {
      ...profiles[0],
      profileId: undefined,
      declaredProfile: false,
    };
    return {
      status: "generic",
      versionStatus,
      profile: { ...generic, name: device.model ?? generic.name, modelName: device.model },
      messages: ["Profil générique. Vérifiez les ports et la version sur le matériel cible."],
    };
  }
  let generic = profiles.find((entry) => !entry.declaredProfile);
  if (!generic && device.model) {
    const defaultModel = adapter.createDevice(device.kind, "Example").model;
    if (defaultModel === device.model && profiles.length) {
      generic = {
        ...profiles[0],
        profileId: undefined,
        name: defaultModel,
        modelName: defaultModel,
        declaredProfile: false,
      };
    }
  }
  if (
    generic &&
    (!device.model || generic.modelName === device.model)
  ) {
    return {
      status: "generic",
      versionStatus,
      profile: generic,
      messages: [
        "Profil générique. Vérifiez les ports et la version sur le matériel cible.",
      ],
    };
  }
  return {
    status: "unknown",
    versionStatus,
    messages: ["Le modèle enregistré ne correspond à aucun profil déclaré."],
  };
}
