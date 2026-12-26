import { ipv4ToNumber, subnetMask, type Device } from "./model.ts";
import { validateHost } from "./validation.ts";
import { reviewCiscoConfiguration } from "./ciscoReview.ts";
import { verificationCommands } from "./verification.ts";

export interface CiscoChangeStep {
  resource: string;
  setting: string;
  apply: string[];
  rollback: string[];
  caution: string;
}

const hostname = /^[a-zA-Z][a-zA-Z0-9-]{0,62}$/;
const vlanName = /^[a-zA-Z0-9_-]{1,32}$/;
const interfaceName = /^[a-zA-Z][a-zA-Z0-9/.-]{0,63}$/;
const vlanResource = /^VLAN ([1-9][0-9]{0,3})$/;

/** Build proposals for a deliberately limited set of explicit Cisco settings. */
export function createCiscoChangePlan(device: Device, source: string) {
  const review = reviewCiscoConfiguration(device, source);
  const steps: CiscoChangeStep[] = [];
  const manual = review.differences.filter((item) => item.status !== "match");
  const matches = new Set(review.differences.filter((item) => item.status === "match").map((item) => `${item.resource}|${item.setting}`));
  function explicitVlans(value: string) {
    return /^\d{1,4}(?:,\d{1,4})*$/.test(value) &&
      value.split(",").every((id) => matches.has(`VLAN ${Number(id)}|Présence`));
  }

  for (const item of manual) {
    if (item.status !== "different" || item.observed === null) continue;
    const { resource, setting, observed, desired } = item;
    let apply: string[] | undefined;
    let rollback: string[] | undefined;
    let caution = "Vérifier les dépendances et l’accès de gestion avant application.";

    if (resource === "global" && setting === "Nom" &&
        hostname.test(observed) && hostname.test(desired)) {
      apply = [`hostname ${desired}`];
      rollback = [`hostname ${observed}`];
    }
    const vlan = vlanResource.exec(resource);
    if (vlan && Number(vlan[1]) <= 4094 && setting === "Nom" &&
        vlanName.test(observed) && vlanName.test(desired)) {
      apply = [`vlan ${vlan[1]}`, ` name ${desired}`, " exit"];
      rollback = [`vlan ${vlan[1]}`, ` name ${observed}`, " exit"];
    }
    const isKnownInterface = device.ports.some((port) => port.name === resource);
    const states = ["Activé", "Désactivé"];
    if (isKnownInterface && interfaceName.test(resource) &&
        setting === "État administratif" && states.includes(observed) &&
        states.includes(desired)) {
      const command = (state: string) => state === "Activé" ? " no shutdown" : " shutdown";
      apply = [`interface ${resource}`, command(desired), " exit"];
      rollback = [`interface ${resource}`, command(observed), " exit"];
      caution = "Ce changement peut interrompre le trafic ou l’accès de gestion. Prévoir une console locale.";
    }
    // Change VLAN membership only if the existing mode and all relevant VLANs
    // are explicitly confirmed. A missing or ambiguous observation stays manual.
    if (device.kind === "switch" && isKnownInterface && interfaceName.test(resource) &&
        matches.has(`${resource}|Mode`)) {
      const port = device.ports.find((item) => item.name === resource)!;
      const access = port.mode === "access" && setting === "VLAN access";
      const trunk = port.mode === "trunk" && setting === "VLAN autorisés";
      if ((access || trunk) && explicitVlans(observed) && explicitVlans(desired)) {
        const prefix = access ? " switchport access vlan " : " switchport trunk allowed vlan ";
        apply = [`interface ${resource}`, prefix + desired, " exit"];
        rollback = [`interface ${resource}`, prefix + observed, " exit"];
        caution = "Ce changement peut interrompre des VLAN ou des accès. Confirmer les deux extrémités de la liaison et tester le retour arrière.";
      }
    }
    // Native VLAN changes require an observed trunk and both VLAN definitions.
    if (device.kind === "switch" && isKnownInterface && interfaceName.test(resource) &&
        setting === "VLAN natif" && matches.has(`${resource}|Mode`)) {
      const port = device.ports.find(item => item.name === resource)!;
      const allowed = port.allowedVlans.split(",");
      if (port.mode === "trunk" && matches.has(`${resource}|VLAN autorisés`) && /^\d{1,4}$/.test(observed) && /^\d{1,4}$/.test(desired) &&
          explicitVlans(observed) && explicitVlans(desired) && allowed.includes(observed) && allowed.includes(desired)) {
        apply = [`interface ${resource}`, ` switchport trunk native vlan ${desired}`, " exit"];
        rollback = [`interface ${resource}`, ` switchport trunk native vlan ${observed}`, " exit"];
        caution = "Le VLAN natif doit être cohérent aux deux extrémités. Vérifier le trafic non marqué et l’accès de gestion.";
      }
    }
    // Change a single explicit IPv4 address only on an observed routed switch port.
    if (device.kind === "switch" && isKnownInterface && interfaceName.test(resource) &&
        setting === "IPv4" && matches.has(`${resource}|Mode`)) {
      const port = device.ports.find(item => item.name === resource)!;
      const mode = review.differences.find(item => item.resource === resource && item.setting === "Mode");
      function addressCommand(value: string) {
        const parts = value.split(" ");
        if (parts.length !== 2) return undefined;
        try {
          const [address, mask] = parts;
          if (![address, mask].every(part => part.split(".").every(piece => String(Number(piece)) === piece))) return undefined;
          ipv4ToNumber(address);
          const prefix = Array.from({ length: 33 }, (_, i) => i).find(i => subnetMask(i) === mask);
          if (prefix === undefined || prefix === 0) return undefined;
          validateHost(address, prefix);
          return ` ip address ${address} ${mask}`;
        } catch { return undefined; }
      }
      const oldCommand = addressCommand(observed), newCommand = addressCommand(desired);
      if (port.mode === "routed" && mode?.observed === "routed" && oldCommand && newCommand) {
        apply = [`interface ${resource}`, newCommand, " exit"];
        rollback = [`interface ${resource}`, oldCommand, " exit"];
        caution = "Le changement d’adresse peut couper la gestion et le routage. Vérifier les routes, les voisins et l’accès console avant application.";
      }
    }
    // Replace one explicitly observed helper on a numbered router interface.
    // Multiple helpers, VRFs and unsupported helper syntax remain manual.
    if (device.kind === "router" && isKnownInterface && interfaceName.test(resource) &&
        setting === "Relais DHCP" && matches.has(`${resource}|IPv4`)) {
      const port = device.ports.find(item => item.name === resource)!;
      function unicast(value: string) {
        try {
          if (value.split(".").length !== 4 || value.split(".").some(part => String(Number(part)) !== part)) return false;
          ipv4ToNumber(value);
          const first = Number(value.split(".")[0]);
          return first > 0 && first < 224 && first !== 127;
        } catch { return false; }
      }
      if (port.mode === "routed" && port.address && !port.vrf && !port.subinterfaces?.length &&
          unicast(observed) && unicast(desired)) {
        apply = [`interface ${resource}`, ` no ip helper-address ${observed}`, ` ip helper-address ${desired}`, " exit"];
        rollback = [`interface ${resource}`, ` no ip helper-address ${desired}`, ` ip helper-address ${observed}`, " exit"];
        caution = "Le relais DHCP sera interrompu pendant le changement. Vérifier la route vers le serveur, les ACL et le bail d’un client avant de poursuivre.";
      }
    }
    // Change only the area of an explicitly configured OSPF interface.
    // A process change or network-statement-only configuration stays manual.
    if (device.kind === "router" && isKnownInterface && interfaceName.test(resource) &&
        setting === "Aire OSPF" && matches.has("global|Processus OSPF") && matches.has(`${resource}|IPv4`)) {
      const port = device.ports.find(item => item.name === resource)!;
      const old = /^(\d+) (\d+)$/.exec(observed);
      const next = /^(\d+) (\d+)$/.exec(desired);
      if (port.mode === "routed" && port.address && !port.vrf && !port.subinterfaces?.length &&
          device.ospf && Number.isInteger(device.ospf.process) && device.ospf.process >= 1 && device.ospf.process <= 65535 &&
          old && next && old[1] === String(device.ospf.process) && next[1] === old[1] &&
          [old[2], next[2]].every(area => String(Number(area)) === area && Number(area) <= 4294967295)) {
        apply = [`interface ${resource}`, ` ip ospf ${desired.replace(" ", " area ")}`, " exit"];
        rollback = [`interface ${resource}`, ` ip ospf ${observed.replace(" ", " area ")}`, " exit"];
        caution = "Le changement d’aire peut couper les voisinages et modifier les routes. Vérifier l’aire du voisin, la continuité avec l’aire 0 et l’accès console.";
      }
    }
    if (!apply || !rollback) continue;
    steps.push({ resource, setting, apply, rollback, caution });
  }
  const proposed = new Set(steps.map((step) => `${step.resource}|${step.setting}`));
  return {
    review,
    steps,
    manual: manual.filter((item) => !proposed.has(`${item.resource}|${item.setting}`)),
    checks: verificationCommands(device),
  };
}

export function formatCiscoChangePlan(device: Device, plan: ReturnType<typeof createCiscoChangePlan>) {
  return [
    `# Plan de modification Cisco — ${device.hostname}`,
    "",
    "## Préparation",
    "- Confirmer l’identité, le modèle et la version de l’équipement.",
    "- Sauvegarder la configuration complète dans un emplacement sécurisé.",
    "- Prévoir une console de récupération et tester chaque étape en laboratoire.",
    "- Examiner les dépendances avant chaque changement. Les commandes ci-dessous sont des propositions à appliquer manuellement.",
    "",
    "## Étapes proposées",
    ...(plan.steps.length ? plan.steps.flatMap((step, index) => [
      `### ${index + 1}. ${step.resource} — ${step.setting}`,
      step.caution,
      "Application après entrée en mode de configuration",
      "```text",
      ...step.apply,
      "```",
      "Retour à la valeur observée, après vérification de l’état courant",
      "```text",
      ...step.rollback,
      "```",
      "",
    ]) : ["Aucune commande proposée pour les écarts observés."]),
    "",
    "## Vérification manuelle nécessaire",
    ...plan.manual.map((item) =>
      `- ${item.resource} / ${item.setting} — observé ${item.observed ?? "indéterminé"}, souhaité ${item.desired}.`),
    `- ${plan.review.unsupportedLines} lignes hors périmètre. Conserver les réglages non analysés.`,
    "",
    "## Contrôles",
    ...plan.checks.map((command) => `- [ ] ${command}`),
    "- Vérifier les accès et les services avant de sauvegarder la configuration de démarrage.",
    "- En cas d’échec, arrêter les changements et utiliser la procédure de récupération approuvée.",
    "",
  ].join("\n");
}
