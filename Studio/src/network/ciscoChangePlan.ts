import type { Device } from "./model.ts";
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
