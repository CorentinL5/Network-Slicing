import type { Device } from "./model.ts";
import { buildDeviceQuickPreview } from "./deviceQuickPreview.ts";

export type ConfigurationLine = { kind: "added" | "removed"; text: string; line: number };

/** Compare generated files by ordered lines, retaining repetitions. Bound memory for large files. */
export function compareConfigurationText(before: string, after: string): ConfigurationLine[] | undefined {
  const a = before.split("\n"), b = after.split("\n");
  if ((a.length + 1) * (b.length + 1) > 2_000_000) return undefined;
  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] = a[i] === b[j] ? 1 + table[(i + 1) * width + j + 1] : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  const changes: ConfigurationLine[] = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { i++; j++; }
    else if (i < a.length && (j === b.length || table[(i + 1) * width + j] >= table[i * width + j + 1])) {
      changes.push({ kind: "removed", line: i + 1, text: a[i++] });
    } else changes.push({ kind: "added", line: j + 1, text: b[j++] });
  }
  return changes;
}

export function compareDeviceConfiguration(original: Device, updated: Device) {
  const before = buildDeviceQuickPreview(original).configuration;
  const after = buildDeviceQuickPreview(updated).configuration;
  if (!before || !after) return undefined;
  return compareConfigurationText(before.text, after.text);
}

export function searchConfiguration(text: string, query: string) {
  const term = query.trim().toLowerCase();
  return term ? text.split("\n").flatMap((line, index) => line.toLowerCase().includes(term) ? [{ line: index + 1, text: line }] : []) : [];
}
