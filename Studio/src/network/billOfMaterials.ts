import type { Topology } from "./projects.ts";
import { summarizePhysical } from "./physical.ts";

export type MaterialCategory = "device" | "rack" | "asset" | "cable";
export type MaterialLine = {
  id: string;
  category: MaterialCategory;
  description: string;
  quantity: number;
};
export const budgetCurrencies = ["EUR", "USD", "GBP", "CHF", "CAD", "AUD", "CNY", "INR", "ZAR", "BRL"] as const;
export type BudgetCurrency = typeof budgetCurrencies[number];

/** Count only declared items. Logical links do not imply a cable type. */
export function materialSchedule(topology: Topology) {
  const lines = new Map<string, MaterialLine>();
  function add(category: MaterialCategory, key: string, description: string) {
    const id = JSON.stringify([category, key]);
    const existing = lines.get(id);
    if (existing) existing.quantity++;
    else lines.set(id, { id, category, description, quantity: 1 });
  }
  for (const { data } of topology.nodes) {
    const model = data.model?.trim() || "";
    const key = JSON.stringify([data.vendor, data.kind, model]);
    add("device", key, [data.vendor, data.kind, model || "Modèle à préciser"].join(" · "));
  }
  const physical = topology.physical;
  for (const rack of physical?.racks ?? [])
    add("rack", String(rack.sizeU), `Baie ${rack.sizeU} U`);
  for (const asset of physical?.assets ?? [])
    add("asset", JSON.stringify([asset.kind, asset.name]), asset.name);
  for (const cable of physical?.cables ?? [])
    add("cable", cable.medium, ({ copper: "Câble cuivre", fiber: "Câble fibre", dac: "Câble DAC" })[cable.medium]);
  const summary = summarizePhysical(topology);
  const endpoints = new Set<string>();
  for (const edge of topology.edges) {
    if (edge.sourceHandle) endpoints.add(JSON.stringify([edge.source, edge.sourceHandle]));
    if (edge.targetHandle) endpoints.add(JSON.stringify([edge.target, edge.targetHandle]));
  }
  return {
    lines: [...lines.values()],
    summary,
    usedPorts: endpoints.size,
    declaredPortProfiles: physical?.ports.length ?? 0,
    unknownModels: topology.nodes.filter((node) => !node.data.model?.trim()).length,
  };
}

/** Input prices use a decimal point and at most two fractional digits. */
export function priceInCents(value: string | undefined): number | null {
  if (value === undefined || !/^\d{1,9}(?:\.\d{1,2})?$/.test(value.trim())) return null;
  const [whole, fraction = ""] = value.trim().split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
export function budgetTotals(lines: MaterialLine[], prices: Record<string, string>) {
  let total = 0;
  let priced = 0;
  for (const line of lines) {
    const cents = priceInCents(prices[line.id]);
    if (cents !== null) {
      total += cents * line.quantity;
      priced++;
    }
  }
  return { cents: total, priced, missing: lines.length - priced };
}

// Prefix spreadsheet formula-like text, including formulas preceded by whitespace.
function csvText(value: string): string {
  const first = [...value].find((character) => character.charCodeAt(0) > 31 && !/\s/.test(character));
  const leadingControl = ["\t", "\r", "\n"].includes(value[0]);
  const safe = (first !== undefined && "=+@-".includes(first)) || leadingControl ? "'" + value : value;
  return '"' + safe.replace(/"/g, '""') + '"';
}
export function materialCsv(lines: MaterialLine[], prices: Record<string, string>, currency: BudgetCurrency): string {
  const rows = [["Categorie", "Description", "Quantite", "Prix unitaire", "Devise", "Total"]];
  for (const line of lines) {
    const cents = priceInCents(prices[line.id]);
    rows.push([
      line.category, line.description, String(line.quantity),
      cents === null ? "" : (cents / 100).toFixed(2), currency,
      cents === null ? "" : (cents * line.quantity / 100).toFixed(2),
    ]);
  }
  return rows.map((row) => row.map(csvText).join(",")).join("\r\n") + "\r\n";
}
