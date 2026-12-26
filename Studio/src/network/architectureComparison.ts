import type { Device } from "./model.ts";
import { snapshotTopology, type Topology } from "./projects.ts";
import { vendors } from "../vendors/index.ts";
import { createCiscoChangePlan, formatCiscoChangePlan } from "./ciscoChangePlan.ts";
import { parseFortigateBaseline, reviewFortigate } from "./fortigateReview.ts";

const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** IDs identify devices across a project's saved revisions. Unrelated projects stay explicit additions/removals. */
export function compareArchitectures(before: Topology, after: Topology) {
  const old = snapshotTopology(before), next = snapshotTopology(after);
  const oldById = new Map(old.nodes.map(node => [node.id, node.data]));
  const newById = new Map(next.nodes.map(node => [node.id, node.data]));
  const added = next.nodes.filter(node => !oldById.has(node.id)).map(node => node.data.hostname);
  const removed = old.nodes.filter(node => !newById.has(node.id)).map(node => node.data.hostname);
  const changed = next.nodes.flatMap(node => {
    const previous = oldById.get(node.id);
    if (!previous || equal(previous, node.data)) return [];
    const fields = [...new Set([...Object.keys(previous), ...Object.keys(node.data)])].filter(key => !equal(previous[key], node.data[key]));
    return [{ id: node.id, before: previous, after: node.data, fields }];
  });
  const edgeKey = (edge: Topology["edges"][number]) => [JSON.stringify([edge.source, edge.sourceHandle]), JSON.stringify([edge.target, edge.targetHandle])].sort().join("↔");
  const oldEdges = new Set(old.edges.map(edgeKey)), newEdges = new Set(next.edges.map(edgeKey));
  return { added, removed, changed, addedLinks: [...newEdges].filter(key => !oldEdges.has(key)).length, removedLinks: [...oldEdges].filter(key => !newEdges.has(key)).length,
    changedSections: (["sites", "siteLinks", "plan", "physical", "flowTests"] as const).filter(key => !equal(old[key], next[key])) };
}

function designChange(before: Device, after: Device) {
  if (before.vendor !== after.vendor || before.kind !== after.kind || before.model !== after.model || before.firmware !== after.firmware) return "Profil ou firmware modifié : procédure manuelle.";
  const adapter = vendors[before.vendor];
  if (!adapter) return "Profil non pris en charge.";
  const baseline = adapter.generate(before).text;
  adapter.generate(after); // Validate proposed design before producing change candidates.
  if (after.vendor === "cisco") return formatCiscoChangePlan(after, createCiscoChangePlan(after, baseline));
  if (after.vendor === "fortinet") {
    const parsed = parseFortigateBaseline(baseline);
    const interfaces = Object.fromEntries(after.ports.flatMap(port => {
      const old = before.ports.find(item => item.name === port.name);
      if (!old) return [];
      return [[port.name, { status: old.enabled !== port.enabled, address: Boolean(old.address && port.address && (old.address !== port.address || old.prefix !== port.prefix)) }]];
    }));
    const plan = reviewFortigate(parsed, after, { hostname: before.hostname !== after.hostname, interfaces });
    return plan.changes.length ? `Application candidate\n\n\`\`\`text\n${plan.forward}\`\`\`\n\nRetour arrière candidat\n\n\`\`\`text\n${plan.rollback}\`\`\`` : "Aucune modification ciblée prise en charge.";
  }
  return "Procédure manuelle pour ce constructeur.";
}

export function architectureChangeReport(before: Topology, after: Topology) {
  const comparison = compareArchitectures(before, after);
  return ["# Comparaison d’architectures — préparation en laboratoire", "Les valeurs initiales proviennent du projet de référence. Confirmer l’état réel, sauvegarder et valider sur matériel avant application. Les champs non couverts par les commandes restent manuels.",
    `Équipements ajoutés : ${comparison.added.join(", ") || "—"}`, `Équipements retirés : ${comparison.removed.join(", ") || "—"}`, `Liaisons : +${comparison.addedLinks} / -${comparison.removedLinks}`, `Autres sections modifiées : ${comparison.changedSections.join(", ") || "—"}`,
    ...comparison.changed.flatMap(item => {
      let candidate: string;
      try { candidate = designChange(item.before, item.after); } catch (error) { candidate = `Procédure manuelle : ${(error as Error).message}`; }
      return [`## ${item.after.hostname}`, `Champs modifiés : ${item.fields.join(", ")}`, candidate];
    })].join("\n\n") + "\n";
}
